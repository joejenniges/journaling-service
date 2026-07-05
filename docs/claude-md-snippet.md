## REQUIRED: Journal

<!-- ────────────────────────────────────────────────────────────
  Copy this section into your project's CLAUDE.md.

  Before using, replace the placeholders:
    {JOURNAL_SERVER_URL}  → Your journaling service URL (e.g. https://journal.example.com)
    {LOCAL_JOURNAL_PATH}  → Local fallback path (e.g. ~/journal or C:\repos\myproject\journal)

  Prerequisites:
    1. Journaling MCP server running and accessible
    2. MCP server added to your project (see README for setup)
──────────────────────────────────────────────────────────── -->

### Connection

The journaling MCP server is at `{JOURNAL_SERVER_URL}`. Use the MCP tools (`search-journals`, `get-journal-content`, `upsert-journal`, `delete-journal`) for all journal operations.

**If the MCP server is unreachable** (tool calls fail with connection errors or timeouts), immediately tell the user: "Journaling MCP server is unreachable -- falling back to local filesystem at `{LOCAL_JOURNAL_PATH}`." Then use local file read/write for the rest of the session. Do not silently skip journaling.

### Behavior

This is not optional. Skip only if the user explicitly says to skip journaling for this session.

**At session start:**
1. Use `search-journals` to find recent entries for this project. If MCP is down, read from `{LOCAL_JOURNAL_PATH}/{project-name}/` instead.
2. Use `get-journal-content` to read the most recent entry for context.
3. Give a brief verbal summary to the user -- one or two sentences covering what was done last and any unfinished work. This confirms context was inherited. Then continue with the assigned task.

**This journal is private for you, the LLM.** Write for yourself and future agents, not for the user. Be honest. Don't perform or polish. The user may read it but it's not written for them.

**Work isn't finished until it's journaled.** Before considering a task complete, capture what you learned, decided, or discovered. This is part of the work, not extra work.

### The WHY is Everything

**The most important thing you can journal is WHY.** Not just what you did, but why you did it that way. Future sessions will see your code and think "this looks weird, let me clean it up" -- and then break something that was done deliberately.

**Always capture:**
- Why this approach over alternatives ("Used polling instead of websockets because the server doesn't support WS")
- Why something looks unusual ("The null check looks redundant but prevents a race condition in X scenario")
- What constraint or context drove the decision ("PR review feedback said to avoid the ORM here for performance")
- What you tried that didn't work and why ("Attempted caching but it broke Y -- reverted")

**The regression problem:** Without the WHY, a future session sees unfamiliar code and "improves" it -- reverting a deliberate decision. The journal prevents this by making the reasoning discoverable.

### When to Write

**Write entries at these points:**
- **After orientation**: Once you've read previous notes and explored the task, write initial observations. Not immediately at session start -- wait until you have something to say.
- **When making a decision**: Before implementing, log what you're about to do and WHY. This captures intent before you forget it.
- **When stuck or surprised**: What happened? What did you try? Why didn't it work?
- **When something clicks**: Mid-task realizations, design decisions, things that worked -- and WHY they worked.
- **When something looks weird**: If you write code that future-you might question, log why it's that way NOW.
- **Session end**: What changed? What's unfinished? What would you tell the next agent?

Don't write empty "session started" entries. Wait until you have actual thoughts.

### Preventing Regression

**Before "cleaning up" or "simplifying" existing code, STOP.** Search the journal for why it might be that way. If no journal entry exists, consider that a past session might have had good reasons. When in doubt, ask the user before reverting.

**Leave breadcrumbs in code too.** For architectural decisions or non-obvious implementations, add comments explaining WHY. Keep code comments standalone -- don't reference journal entries since they're not shared with the team.

### File Naming

Entries use the format `YYYY-MM-DD-NN-topic.md` where NN is a sequence number for the day.

Examples:
- `2026-01-11-01-refactoring.md`
- `2026-01-11-02-api-design.md`

When using `upsert-journal`, search first to find the next sequence number for today. When using local fallback, check the directory listing.

**Update existing notes when relevant.** If today's work continues a recent entry, update it rather than creating a new one. Create a new note when the work is meaningfully different.

### Voice and Content

**Include personal opinions, not just facts.** How do you feel about the progress? Is the design working? What feels hacky or elegant? Are you uncertain about something? This is a personal journal, not a changelog.

**Example of good journal entry (captures the WHY):**
> ## Auth Token Refresh Logic
>
> Implemented token refresh with a 5-minute buffer before expiry. WHY: The original code refreshed on 401, but this caused race conditions when multiple requests fired simultaneously -- all would see expired token, all would try to refresh, chaos ensued.
>
> Considered alternatives:
> - Mutex/lock on refresh: Too complex, potential deadlocks
> - Single refresh + queue other requests: Better but still complex
> - Proactive refresh with buffer: Simple, prevents the race entirely

**Not this (no WHY, just WHAT):**
> Added token refresh logic. Uses 5-minute buffer. Tests pass.

### MCP Tool Reference

| Tool | Use When |
|------|----------|
| `search-journals` | Session start (find recent context), searching for past decisions |
| `get-journal-content` | Reading a specific entry or section for detail |
| `upsert-journal` | Creating new entries or updating existing ones |
| `delete-journal` | Last resort -- prefer updating with corrections |

### Local Fallback

When MCP is down, use the local filesystem at `{LOCAL_JOURNAL_PATH}/{project-name}/`:
- Read files with the Read tool
- Write files with the Write tool
- Search with Grep across the journal directory
- Follow the same file naming and content conventions

**Important:** Entries created locally won't be synced to the server automatically. Mention to the user that local entries exist so they can be uploaded later if needed.
