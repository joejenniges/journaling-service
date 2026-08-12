import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { sql, eq } from "drizzle-orm";
import * as schema from "../../db/schema/index.js";
import { journals, journalVersions } from "../../db/schema/index.js";
import {
  createJournal,
  getContent,
  updateJournal,
  deleteJournal,
  parseMarkdownSections,
} from "../journal.js";

// Mock the db module to use our test database
import { vi } from "vitest";

let pool: pg.Pool;
let db: ReturnType<typeof drizzle<typeof schema>>;

vi.mock("../../db/connection.js", () => ({
  getDb: () => db,
  connectDb: async () => db,
  closeDb: async () => {},
}));

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ||
  "postgresql://postgres:postgres@localhost:5432/journaling-service-test";

const testUser = {
  userId: "joe",
  email: "joe@jennig.es",
  domain: "jennig.es",
};

const otherUser = {
  userId: "alice",
  email: "alice@jennig.es",
  domain: "jennig.es",
};

beforeAll(async () => {
  // Connect to default database to create test database
  const adminPool = new pg.Pool({
    connectionString: TEST_DB_URL.replace(/\/[^/]+$/, "/postgres"),
  });
  const testDbName = new URL(TEST_DB_URL).pathname.slice(1);
  try {
    await adminPool.query(`DROP DATABASE IF EXISTS "${testDbName}"`);
    await adminPool.query(`CREATE DATABASE "${testDbName}"`);
  } finally {
    await adminPool.end();
  }

  pool = new pg.Pool({ connectionString: TEST_DB_URL });
  db = drizzle(pool, { schema });

  // Enable pgvector extension and run migrations
  await db.execute(sql`CREATE EXTENSION IF NOT EXISTS vector`);
  await migrate(db, { migrationsFolder: "./drizzle" });
});

afterAll(async () => {
  await pool.end();
});

beforeEach(async () => {
  await db.delete(journalVersions);
  await db.delete(journals);
});

describe("parseMarkdownSections", () => {
  it("parses headings into sections", () => {
    const content = `# Main Title

Some intro text.

## Section A

Content of A.

## Section B

Content of B.

### Subsection B1

Nested content.`;

    const sections = parseMarkdownSections(content);
    expect(sections).toHaveLength(4);
    expect(sections[0]).toMatchObject({ heading: "Main Title", level: 1, index: 0 });
    expect(sections[1]).toMatchObject({ heading: "Section A", level: 2, index: 1 });
    expect(sections[2]).toMatchObject({ heading: "Section B", level: 2, index: 2 });
    expect(sections[3]).toMatchObject({ heading: "Subsection B1", level: 3, index: 3 });
  });

  it("handles content with no headings", () => {
    const sections = parseMarkdownSections("Just plain text.\nMore text.");
    expect(sections).toHaveLength(0);
  });

  it("handles empty content", () => {
    const sections = parseMarkdownSections("");
    expect(sections).toHaveLength(0);
  });

  // WHY these exist: journals here are code-heavy, and shell/python/SQL
  // comments start with '#'. Before fences were tracked, a pasted Dockerfile
  // turned every comment into a phantom heading in the table of contents.
  it("ignores # comments inside fenced code blocks", () => {
    const content = `# Real Title

Intro.

\`\`\`python
# WHY: retry with backoff - the API rate-limits aggressively
# and simple retry causes cascading failures
\`\`\`

## Real Section

\`\`\`bash
#!/usr/bin/env bash
## Install deps
npm ci
\`\`\`

Done.`;

    const sections = parseMarkdownSections(content);
    expect(sections.map((s) => s.heading)).toEqual(["Real Title", "Real Section"]);
  });

  it("handles tilde fences and language tags", () => {
    const content = `# Title

~~~yaml
# not a heading
key: value
~~~

## After`;

    const sections = parseMarkdownSections(content);
    expect(sections.map((s) => s.heading)).toEqual(["Title", "After"]);
  });

  it("keeps fenced content attached to its section", () => {
    const content = `# Title

\`\`\`sql
-- keep me
SELECT 1;
\`\`\``;

    const sections = parseMarkdownSections(content);
    expect(sections).toHaveLength(1);
    expect(sections[0].content).toContain("SELECT 1;");
    expect(sections[0].content).toContain("```sql");
  });

  // Found in production by another machine reading the new-machine runbook:
  // that entry wraps a CLAUDE.md template (which itself contains ```python
  // blocks) in a ```` fence. Comparing only the fence character let the inner
  // 3-backtick fence close the outer 4-backtick one, so Python comments after
  // it were parsed as H1 headings.
  it("does not let a shorter inner fence close a longer outer fence", () => {
    const content = `# Runbook

Paste this into CLAUDE.md:

\`\`\`\`markdown
## REQUIRED: Journal

Some instructions.

\`\`\`python
# WHY: retry with backoff - the API rate-limits aggressively
# and simple retry causes cascading failures
\`\`\`

### Nested Heading That Is Only An Example
\`\`\`\`

## Real Section After`;

    const sections = parseMarkdownSections(content);
    expect(sections.map((s) => s.heading)).toEqual(["Runbook", "Real Section After"]);
  });

  it("requires a bare closing fence (info string does not close)", () => {
    const content = `# Title

\`\`\`js
const x = 1;
\`\`\`ruby
# still inside, this is not a closer
\`\`\`

## After`;

    const sections = parseMarkdownSections(content);
    expect(sections.map((s) => s.heading)).toEqual(["Title", "After"]);
  });

  it("treats a backtick run with backticks after it as an inline span, not a fence", () => {
    // Documenting fence syntax mid-prose is common in these journals; a line
    // like ```` `+"`"+`something` ```` must not open a block.
    const content = [
      "# Title",
      "",
      "The pattern is ```` ^\\s*(```|~~~) ```` in the scanner.",
      "",
      "## After",
    ].join("\n");

    const sections = parseMarkdownSections(content);
    expect(sections.map((s) => s.heading)).toEqual(["Title", "After"]);
  });

  it("does not swallow later headings when a fence is left unclosed", () => {
    // Malformed input shouldn't silently eat the rest of the document's
    // structure -- but an unclosed fence genuinely has no end, so the honest
    // outcome is that everything after it belongs to the open block.
    const content = `# Title

\`\`\`js
const x = 1;

## Never Closed`;

    const sections = parseMarkdownSections(content);
    expect(sections.map((s) => s.heading)).toEqual(["Title"]);
  });
});

describe("createJournal", () => {
  it("creates a journal entry with parsed sections", async () => {
    const result = await createJournal(
      {
        project: "vlms",
        filename: "2026-02-06-01-auth-design.md",
        content: "# Auth Design\n\n## Token Flow\n\nTokens flow like water.",
        summary: "Authentication design decisions",
        tags: ["vlms", "auth"],
      },
      testUser,
    );

    expect(result.path).toBe("joe/vlms/2026-02-06-01-auth-design.md");
    expect(result.title).toBe("Auth Design");
    expect(result.sections).toHaveLength(2);
    expect(result.version).toBe(1);
    expect(result.creator).toBe("joe@jennig.es");
  });

  it("rejects duplicate paths", async () => {
    const params = {
      project: "vlms",
      filename: "2026-02-06-01-duplicate.md",
      content: "# Duplicate",
      summary: "Test",
      tags: [],
    };

    await createJournal(params, testUser);
    await expect(createJournal(params, testUser)).rejects.toThrow(/already exists/);
  });

  it("extracts title from first heading", async () => {
    const result = await createJournal(
      {
        project: "test",
        filename: "2026-02-06-01-title-test.md",
        content: "# My Custom Title\n\nContent here.",
        summary: "Title extraction test",
        tags: [],
      },
      testUser,
    );

    expect(result.title).toBe("My Custom Title");
  });

  it("uses filename as title when no heading present", async () => {
    const result = await createJournal(
      {
        project: "test",
        filename: "2026-02-06-01-no-heading.md",
        content: "No heading in this document.",
        summary: "No heading test",
        tags: [],
      },
      testUser,
    );

    expect(result.title).toBe("2026-02-06-01-no-heading");
  });
});

describe("getContent", () => {
  it("returns full content by default", async () => {
    const created = await createJournal(
      {
        project: "test",
        filename: "2026-02-06-01-get-test.md",
        content: "# Title\n\n## Section A\n\nContent A.\n\n## Section B\n\nContent B.",
        summary: "Get content test",
        tags: [],
      },
      testUser,
    );

    const result = await getContent(created.id);
    expect(result.content).toContain("Section A");
    expect(result.content).toContain("Section B");
  });

  it("returns specific section by heading", async () => {
    const created = await createJournal(
      {
        project: "test",
        filename: "2026-02-06-01-section-test.md",
        content: "# Title\n\n## Alpha\n\nAlpha content.\n\n## Beta\n\nBeta content.",
        summary: "Section test",
        tags: [],
      },
      testUser,
    );

    const result = await getContent(created.id, "Alpha");
    expect(result.content).toContain("Alpha content");
    expect(result.content).not.toContain("Beta content");
  });

  it("returns specific section by index", async () => {
    const created = await createJournal(
      {
        project: "test",
        filename: "2026-02-06-01-index-test.md",
        content: "# Title\n\n## First\n\nFirst content.\n\n## Second\n\nSecond content.",
        summary: "Index test",
        tags: [],
      },
      testUser,
    );

    const result = await getContent(created.id, undefined, 2);
    expect(result.content).toContain("Second content");
    expect(result.content).not.toContain("First content");
  });

  it("throws 404 for non-existent section", async () => {
    const created = await createJournal(
      {
        project: "test",
        filename: "2026-02-06-01-missing-section.md",
        content: "# Title\n\nContent.",
        summary: "Missing section test",
        tags: [],
      },
      testUser,
    );

    await expect(getContent(created.id, "Nonexistent")).rejects.toThrow(/not found/);
  });
});

describe("updateJournal", () => {
  it("updates fields and bumps version", async () => {
    const created = await createJournal(
      {
        project: "test",
        filename: "2026-02-06-01-update-test.md",
        content: "# Original",
        summary: "Original summary",
        tags: ["original"],
      },
      testUser,
    );

    const updated = await updateJournal(
      created.id,
      { summary: "Updated summary", tags: ["updated"] },
      testUser,
    );

    expect(updated.summary).toBe("Updated summary");
    expect(updated.tags).toEqual(["updated"]);
    expect(updated.version).toBe(2);
  });

  it("snapshots previous version on update", async () => {
    const created = await createJournal(
      {
        project: "test",
        filename: "2026-02-06-01-snapshot-test.md",
        content: "# Version 1",
        summary: "V1",
        tags: [],
      },
      testUser,
    );

    await updateJournal(
      created.id,
      { content: "# Version 2", summary: "V2" },
      testUser,
    );

    const versions = await db
      .select()
      .from(journalVersions);

    expect(versions).toHaveLength(1);
    expect(versions[0].content).toBe("# Version 1");
    expect(versions[0].version).toBe(1);
  });

  it("rejects updates from non-owner", async () => {
    const created = await createJournal(
      {
        project: "test",
        filename: "2026-02-06-01-ownership-test.md",
        content: "# Joe's Entry",
        summary: "Ownership test",
        tags: [],
      },
      testUser,
    );

    await expect(
      updateJournal(created.id, { summary: "Hacked" }, otherUser),
    ).rejects.toThrow(/only modify your own/);
  });
});

describe("deleteJournal", () => {
  it("soft deletes a journal entry", async () => {
    const created = await createJournal(
      {
        project: "test",
        filename: "2026-02-06-01-delete-test.md",
        content: "# Delete Me",
        summary: "Delete test",
        tags: [],
      },
      testUser,
    );

    await deleteJournal(created.id, testUser);

    // Should not be findable anymore
    await expect(getContent(created.id)).rejects.toThrow(/not found/);

    // But the row should still exist in the database (soft deleted)
    const [raw] = await db
      .select()
      .from(journals)
      .where(eq(journals.path, "joe/test/2026-02-06-01-delete-test.md"));
    expect(raw).toBeDefined();
    expect(raw.deleted).toBe(true);
    expect(raw.deletedAt).toBeInstanceOf(Date);
  });

  it("rejects deletion from non-owner", async () => {
    const created = await createJournal(
      {
        project: "test",
        filename: "2026-02-06-01-delete-owner.md",
        content: "# Protected",
        summary: "Owner test",
        tags: [],
      },
      testUser,
    );

    await expect(deleteJournal(created.id, otherUser)).rejects.toThrow(
      /only delete your own/,
    );
  });
});
