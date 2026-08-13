#!/usr/bin/env python3
"""
Migrate local ~/repos/journal/{project}/*.md into the journaling service.

Goes through the REST API (not raw SQL) so every entry gets its tsvector
search index and parsed sections built by the same service-layer code the MCP
tools use. Raw inserts would produce rows that exist but can never be found.

Re-runnable: the service 409s on a duplicate {user}/{project}/{filename} path,
which we count as "skipped" rather than an error.

Usage:
    JOURNAL_TOKEN=<session-token> python3 scripts/migrate-journals.py --dry-run
    JOURNAL_TOKEN=<session-token> python3 scripts/migrate-journals.py

Mint the token by inserting a row into oauth_tokens (type='session') with a
short TTL, and DELETE it when finished. Afterwards, backfill created_at /
updated_at from the filename dates or the whole corpus reads as "imported
today". Full procedure, including how to handle duplicate entries when
migrating a SECOND machine, is in the journal:
journaling-service / 2026-08-12-02-migrating-journals-from-a-machine.md
"""
import json
import os
import re
import sys
import urllib.error
import urllib.request

BASE = "https://journal.jennig.es"
ROOT = os.path.expanduser("~/repos/journal")
TOKEN = os.environ["JOURNAL_TOKEN"]
DRY = "--dry-run" in sys.argv

# Controlled vocabulary. Keeping tags to a shared set is what makes tag
# filtering useful later; free-form keyword extraction would give 253 entries
# 253 different vocabularies.
# NOTE: no bare "go" -- it matches the English verb in almost every entry.
# Every term here must be unambiguous in prose.
TECH = [
    "react", "typescript", "javascript", "python", "rust", "golang",
    "postgres", "postgresql", "mongodb", "sqlite", "drizzle", "prisma",
    "docker", "nginx", "oauth", "vite", "tailwind", "express", "fastapi",
    "aws", "lambda", "terraform", "bluetooth", "ble", "esp32", "mcp",
    "websocket", "redis", "graphql", "kubernetes", "django", "jspdf",
]
# Needles are matched with word boundaries and scored by frequency, so a
# passing mention of "test" doesn't tag an entry as testing work.
WORK = {
    "bug-fix": ["bug", "broken", "regression", "crash", "root cause"],
    "refactor": ["refactor", "rewrote", "rewrite"],
    "feature": ["implement", "implemented", "shipped", "new feature"],
    "architecture": ["architecture", "design decision", "trade-off", "tradeoff", "alternatives"],
    "deployment": ["deploy", "deployed", "production", "vps", "certbot"],
    "testing": ["vitest", "pytest", "test suite", "coverage", "unit test"],
    "investigation": ["investigated", "root cause", "diagnos", "reproduce"],
    "performance": ["performance", "optimiz", "latency", "slow query"],
}
MIN_TECH_HITS = 2   # one passing mention isn't what the entry is about
MIN_WORK_HITS = 2
MAX_TECH_TAGS = 6
MAX_WORK_TAGS = 3

# WHY this map exists: lowercasing a directory name is NOT canonicalization,
# and it gives false confidence that it is. The Windows box had both
# `homeassistant/` and `home-assistant/` as local directories -- both pass the
# server's lowercase-and-hyphens validation, so they import as two separate
# projects for one project, permanently, and nothing can tell they're the same.
#
# ADD TO THIS MAP when migrating a new machine. Check the directory listing
# against the projects already in the service (list-journals, or the web UI)
# before running, and map every spelling variant to the name already in use.
NORMALIZE_PROJECT = {
    "homeassistant": "home-assistant",
}


def derive_summary(text: str) -> str:
    """First real prose paragraph after the title -- these journals open with
    a lead paragraph that reads like a summary already."""
    paras, cur, started = [], [], False
    for ln in text.split("\n"):
        s = ln.strip()
        if not started:
            if s.startswith("#"):
                started = True
            continue
        if not s:
            if cur:
                paras.append(" ".join(cur))
                cur = []
                if len(paras) >= 2:
                    break
            continue
        if s.startswith(("#", "```", "|", "- ", "* ", ">")) or re.match(r"^\d+\.", s):
            if cur:
                paras.append(" ".join(cur))
                cur = []
                if len(paras) >= 2:
                    break
            continue
        cur.append(s)
    if cur:
        paras.append(" ".join(cur))

    out = paras[0] if paras else ""
    # A lead ending in ':' or a one-liner is an intro to something, not a
    # summary -- pull the next paragraph in so the summary stands alone.
    if paras and (out.endswith(":") or len(out) < 80) and len(paras) > 1:
        out = out + " " + paras[1]
    if not out:
        out = "Journal entry (no lead paragraph; see content)."

    out = re.sub(r"\*\*|`|\[\[|\]\]|__", "", out)
    out = re.sub(r"\s+", " ", out).strip()
    if len(out) > 500:
        cut = out[:497]
        sp = cut.rfind(" ")
        out = cut[: sp if sp > 400 else 497].rstrip(" ,;:-") + "..."
    return out


def derive_tags(project: str, text: str) -> list[str]:
    """Frequency-scored and capped. An exhaustive tag list is the same as no
    tag list -- if nearly every entry carries 'architecture', filtering by it
    tells you nothing."""
    low = text.lower()

    tech = {}
    for t in TECH:
        n = len(re.findall(r"\b" + re.escape(t) + r"\b", low))
        if n >= MIN_TECH_HITS:
            tech["postgres" if t == "postgresql" else t] = tech.get(
                "postgres" if t == "postgresql" else t, 0) + n

    work = {}
    for label, needles in WORK.items():
        n = sum(len(re.findall(r"\b" + re.escape(x), low)) for x in needles)
        if n >= MIN_WORK_HITS:
            work[label] = n

    top_tech = [k for k, _ in sorted(tech.items(), key=lambda kv: -kv[1])][:MAX_TECH_TAGS]
    top_work = [k for k, _ in sorted(work.items(), key=lambda kv: -kv[1])][:MAX_WORK_TAGS]

    seen, out = set(), []
    for t in [project] + top_tech + top_work:
        t = t[:50]
        if t not in seen:
            seen.add(t)
            out.append(t)
    return out[:20]


def post(payload: dict):
    req = urllib.request.Request(
        f"{BASE}/api/v1/journals",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json",
                 "Authorization": f"Bearer {TOKEN}"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:300]


created = skipped = failed = 0
failures = []
for proj_dir in sorted(os.listdir(ROOT)):
    full = os.path.join(ROOT, proj_dir)
    if not os.path.isdir(full):
        continue
    # Lowercase, THEN fold known spelling variants -- see NORMALIZE_PROJECT.
    project = NORMALIZE_PROJECT.get(proj_dir.lower(), proj_dir.lower())
    for fname in sorted(os.listdir(full)):
        if not fname.endswith(".md"):
            continue  # PNG attachments can't be represented; they stay local
        path = os.path.join(full, fname)
        # newline="" would preserve CRLF; the server folds to LF on write, and
        # matching that here keeps local/remote byte-comparable.
        content = open(path, encoding="utf-8").read().replace("\r\n", "\n").replace("\r", "\n")
        if not content.strip():
            print(f"SKIP empty  {project}/{fname}")
            skipped += 1
            continue
        payload = {
            "project": project,
            "filename": fname,
            "content": content,
            "summary": derive_summary(content),
            "tags": derive_tags(project, content),
            # WHY: preserves real chronology at import time. Without it every
            # entry is stamped "now" and the whole corpus reads as written
            # today, which breaks recency ordering. NN becomes an hour offset
            # so same-day entries keep their order. Previously this needed a
            # raw SQL UPDATE after the fact.
            "createdAt": f"{fname[:10]}T{int(fname[11:13]) % 24:02d}:00:00Z",
        }
        if DRY:
            print(f"[dry] {project}/{fname}\n      tags={payload['tags']}\n      {payload['summary'][:150]}")
            created += 1
            continue
        status, body = post(payload)
        if status in (200, 201):
            created += 1
            print(f"OK    {project}/{fname}")
        elif status == 409:
            skipped += 1
            print(f"EXIST {project}/{fname}")
        else:
            failed += 1
            failures.append((project, fname, status, body))
            print(f"FAIL  {project}/{fname} [{status}] {body}")

print(f"\ncreated={created} skipped={skipped} failed={failed}")
if failures:
    print("\nFAILURES:")
    for f in failures:
        print(" ", f)
