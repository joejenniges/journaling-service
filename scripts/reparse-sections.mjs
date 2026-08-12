/**
 * Re-derive `sections` and `search_vector` for existing journal entries.
 *
 * WHY this exists: `sections` is computed on write and stored, so fixing
 * parseMarkdownSections does nothing for rows written by the old parser --
 * every entry containing a fenced code block still carries phantom headings
 * from '#' comments.
 *
 * WHY not go through updateJournal(): that bumps `version` and writes a
 * journal_versions snapshot per entry, filling the history with no-op
 * revisions that say nothing about the work. Content is unchanged here; only
 * derived columns are rewritten, so this touches exactly those two and leaves
 * version/updated_at alone.
 *
 * WHY it imports the service functions rather than reimplementing them: a
 * hand-rolled copy of the tsvector weighting drifts the moment the real one
 * changes.
 *
 * Run inside the app container, which already has DATABASE_URL:
 *   docker cp scripts/reparse-sections.mjs journaling-app:/app/reparse.mjs
 *   docker exec journaling-app node /app/reparse.mjs [--dry-run]
 */
import { eq } from "drizzle-orm";
import { connectDb, getDb, closeDb } from "./dist/db/connection.js";
import { journals } from "./dist/db/schema/index.js";
import { parseMarkdownSections, buildSearchVector } from "./dist/services/journal.js";

const DRY = process.argv.includes("--dry-run");

await connectDb();
const db = getDb();

const rows = await db.select().from(journals);
let changed = 0;
let unchanged = 0;

for (const row of rows) {
  const sections = parseMarkdownSections(row.content);
  const before = (row.sections ?? []).map((s) => s.heading);
  const after = sections.map((s) => s.heading);
  const differs = JSON.stringify(before) !== JSON.stringify(after);

  if (!differs) {
    unchanged++;
    continue;
  }

  changed++;
  const removed = before.filter((h) => !after.includes(h));
  console.log(`${row.path}\n   dropped ${removed.length} phantom heading(s): ${JSON.stringify(removed.slice(0, 4))}`);

  if (DRY) continue;

  await db
    .update(journals)
    .set({
      sections,
      searchVector: buildSearchVector(row.title, row.summary, sections, row.content),
    })
    .where(eq(journals.id, row.id));
}

console.log(`\n${DRY ? "[dry-run] " : ""}changed=${changed} unchanged=${unchanged} total=${rows.length}`);
await closeDb();
process.exit(0);
