import { eq, and, desc, sql, count } from "drizzle-orm";
import type {
  JournalSection,
  JournalRow,
  GetContentResponse,
  SearchResponse,
  SearchResult,
  UserInfo,
} from "../types.js";
import type { UpsertJournal, UpdateJournal, ListJournals } from "../schemas.js";
import { ERROR_CODES } from "../constants.js";
import { journals, journalVersions } from "../db/schema/index.js";
import { getDb } from "../db/connection.js";
import { AppError } from "../middleware/errors.js";

// --- UUID Validation ---

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(id: string): boolean {
  return UUID_RE.test(id);
}

// --- Section Parsing ---

export function parseMarkdownSections(content: string): JournalSection[] {
  const lines = content.split("\n");
  const sections: JournalSection[] = [];
  let currentSection: Partial<JournalSection> | null = null;
  let contentLines: string[] = [];
  let index = 0;
  // WHY: journals in this corpus are code-heavy -- the convention actively
  // encourages pasting shell/python/SQL snippets, and those comments start
  // with '#'. Without tracking fences, `# Create the database` inside a code
  // block becomes an H1, polluting the table of contents returned on every
  // read and feeding noise into the search vector (which weights headings).
  //
  // WHY length matters and not just the character: entries that document
  // markdown (runbooks pasting a CLAUDE.md template) wrap 3-backtick blocks
  // inside a 4-backtick block. Comparing only the character makes the inner
  // ```python close the outer ```` fence, and everything after it is treated
  // as prose again -- which is exactly how two Python comment lines became
  // headings in the new-machine runbook. Per CommonMark a closing fence must
  // use the same character, be AT LEAST as long as the opener, and contain
  // nothing but fence characters.
  let fenceChar: string | null = null;
  let fenceLen = 0;

  for (const line of lines) {
    const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
    if (fenceMatch) {
      const char = fenceMatch[1][0];
      const len = fenceMatch[1].length;
      const rest = fenceMatch[2];

      if (fenceChar === null) {
        // Opening fence. A backtick info string may not contain backticks --
        // that construct is an inline code span, not a block.
        if (!(char === "`" && rest.includes("`"))) {
          fenceChar = char;
          fenceLen = len;
        }
      } else if (char === fenceChar && len >= fenceLen && rest.trim() === "") {
        fenceChar = null;
        fenceLen = 0;
      }
      contentLines.push(line);
      continue;
    }
    if (fenceChar !== null) {
      contentLines.push(line);
      continue;
    }

    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      if (currentSection) {
        currentSection.content = contentLines.join("\n").trim();
        sections.push(currentSection as JournalSection);
      }
      currentSection = {
        heading: headingMatch[2].trim(),
        level: headingMatch[1].length,
        index: index++,
        content: "",
      };
      contentLines = [];
    } else {
      contentLines.push(line);
    }
  }

  if (currentSection) {
    currentSection.content = contentLines.join("\n").trim();
    sections.push(currentSection as JournalSection);
  }

  return sections;
}

function extractTitle(content: string, filename: string): string {
  const firstHeading = content.match(/^#\s+(.+)$/m);
  return firstHeading ? firstHeading[1].trim() : filename.replace(/\.md$/, "");
}

// --- Search Vector ---
// WHY: Computing tsvector in application rather than a PG trigger because all writes
// go through createJournal()/updateJournal(). Keeps the weighted ranking logic visible,
// testable, and avoids trigger debugging. The trigger approach would also struggle to
// extract section headings from JSONB easily.

// Exported so backfills can re-derive the vector with the same weighting as a
// normal write. Anything recomputing search_vector must call THIS -- a
// hand-rolled copy in a migration script silently drifts from the real
// ranking the moment weights change here.
export function buildSearchVector(title: string, summary: string, sections: JournalSection[], content: string) {
  return sql`(
    setweight(to_tsvector('english', ${title}), 'A') ||
    setweight(to_tsvector('english', ${summary}), 'B') ||
    setweight(to_tsvector('english', ${sections.map(s => s.heading).join(" ")}), 'C') ||
    setweight(to_tsvector('english', ${content}), 'D')
  )`;
}

/**
 * WHY normalize line endings on write: machines disagree. The Mac uploads LF,
 * the Windows box CRLF, and the same entry synced from both is byte-different
 * while being semantically identical. Any sync client that compares content
 * then rediscovers a full set of phantom conflicts on every run -- during the
 * second machine's migration this misclassified 79 entries as conflicts.
 * Markdown assigns no meaning to \r, so folding to LF costs nothing and makes
 * cross-machine comparison work by default.
 */
export function normalizeLineEndings(content: string): string {
  return content.replace(/\r\n?/g, "\n");
}

// --- CRUD Operations ---

export async function createJournal(
  params: UpsertJournal,
  user: UserInfo,
): Promise<GetContentResponse> {
  const db = getDb();
  const path = `${user.userId}/${params.project}/${params.filename}`;
  const content = normalizeLineEndings(params.content);

  // Check for duplicate path
  const existing = await db.query.journals.findFirst({
    where: and(eq(journals.path, path), eq(journals.deleted, false)),
  });
  if (existing) {
    // WHY the details payload: a sync client that hits this conflict needs the
    // existing entry's id to compare content or update it, and the only other
    // route was guessing at search text and matching the returned path. The
    // server can answer exactly; make it.
    throw new AppError(
      409,
      ERROR_CODES.CONFLICT,
      `Journal already exists at path: ${path}`,
      { id: existing.id, path, updatedAt: existing.updatedAt.toISOString(), version: existing.version },
    );
  }

  const title = params.title || extractTitle(content, params.filename);
  const sections = parseMarkdownSections(content);
  const now = new Date();
  // Callers may supply the original authoring time when importing history.
  const createdAt = params.createdAt ?? now;

  const [row] = await db.insert(journals).values({
    userId: user.userId,
    project: params.project,
    filename: params.filename,
    path,
    title,
    summary: params.summary,
    content,
    sections,
    tags: params.tags,
    creator: user.email,
    createdAt,
    // WHY updatedAt tracks createdAt on import: an entry imported with its
    // real date must not sort as "just updated" -- ordering by updatedAt is
    // how session-start recency works.
    updatedAt: createdAt,
    deleted: false,
    deletedAt: null,
    version: 1,
    searchVector: buildSearchVector(title, params.summary, sections, content),
  }).returning();

  return formatResponse(row);
}

export async function getContent(
  id: string,
  section?: string,
  sectionIndex?: number,
): Promise<GetContentResponse> {
  if (!isValidUuid(id)) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, "Invalid journal ID");
  }

  const db = getDb();
  const row = await db.query.journals.findFirst({
    where: and(eq(journals.id, id), eq(journals.deleted, false)),
  });

  if (!row) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, "Journal entry not found");
  }

  const response = formatResponse(row);
  const sectionsList = (row.sections ?? []) as JournalSection[];

  // Filter to a specific section if requested
  if (section !== undefined) {
    const matched = sectionsList.find(
      (s) => s.heading.toLowerCase() === section.toLowerCase(),
    );
    if (!matched) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, `Section "${section}" not found`);
    }
    response.content = `${"#".repeat(matched.level)} ${matched.heading}\n\n${matched.content}`;
  } else if (sectionIndex !== undefined) {
    const matched = sectionsList[sectionIndex];
    if (!matched) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, `Section at index ${sectionIndex} not found`);
    }
    response.content = `${"#".repeat(matched.level)} ${matched.heading}\n\n${matched.content}`;
  }

  return response;
}

export async function updateJournal(
  id: string,
  params: UpdateJournal,
  user: UserInfo,
  isAdmin?: boolean,
): Promise<GetContentResponse> {
  if (!isValidUuid(id)) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, "Invalid journal ID");
  }

  const db = getDb();
  const existing = await db.query.journals.findFirst({
    where: and(eq(journals.id, id), eq(journals.deleted, false)),
  });

  if (!existing) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, "Journal entry not found");
  }

  if (existing.userId !== user.userId && !isAdmin) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, "You can only modify your own journal entries");
  }

  // Snapshot the current version before updating
  await db.insert(journalVersions).values({
    journalId: existing.id,
    version: existing.version,
    content: existing.content,
    summary: existing.summary,
    updatedBy: user.email,
    createdAt: new Date(),
  });

  // Build update
  const update: Record<string, unknown> = {
    updatedAt: new Date(),
    version: existing.version + 1,
  };

  let newContent = existing.content;
  let newTitle = existing.title;
  let newSummary = existing.summary;
  const existingSections = (existing.sections ?? []) as JournalSection[];
  let newSections = existingSections;

  if (params.content !== undefined) {
    // Same LF folding as create -- otherwise an entry's line endings depend on
    // which machine last edited it.
    newContent = normalizeLineEndings(params.content);
    update.content = newContent;
    newSections = parseMarkdownSections(newContent);
    update.sections = newSections;
    if (!params.title) {
      newTitle = extractTitle(newContent, existing.filename);
      update.title = newTitle;
    }
  }
  if (params.summary !== undefined) {
    newSummary = params.summary;
    update.summary = params.summary;
  }
  if (params.tags !== undefined) update.tags = params.tags;
  if (params.title !== undefined) {
    newTitle = params.title;
    update.title = params.title;
  }
  if (params.project !== undefined) {
    update.project = params.project;
    update.path = `${user.userId}/${params.project}/${params.filename || existing.filename}`;
  }
  if (params.filename !== undefined) {
    update.filename = params.filename;
    update.path = `${user.userId}/${params.project || existing.project}/${params.filename}`;
  }

  // Recompute search vector when content, title, or summary change
  if (params.content !== undefined || params.title !== undefined || params.summary !== undefined) {
    update.searchVector = buildSearchVector(newTitle, newSummary, newSections, newContent);
  }

  const [updated] = await db.update(journals)
    .set(update)
    .where(eq(journals.id, id))
    .returning();

  if (!updated) throw new AppError(500, ERROR_CODES.INTERNAL_ERROR, "Failed to retrieve updated document");

  return formatResponse(updated);
}

export async function deleteJournal(id: string, user: UserInfo, isAdmin?: boolean): Promise<void> {
  if (!isValidUuid(id)) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, "Invalid journal ID");
  }

  const db = getDb();
  const existing = await db.query.journals.findFirst({
    where: and(eq(journals.id, id), eq(journals.deleted, false)),
  });

  if (!existing) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, "Journal entry not found");
  }

  if (existing.userId !== user.userId && !isAdmin) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, "You can only delete your own journal entries");
  }

  await db.update(journals)
    .set({ deleted: true, deletedAt: new Date() })
    .where(eq(journals.id, id));
}

// --- List (no text search) ---

export async function listJournals(params: ListJournals): Promise<SearchResponse> {
  const db = getDb();
  const conditions = [eq(journals.deleted, false)];

  if (params.tags) {
    const tagList = params.tags.split(",").map((t) => t.trim()).filter(Boolean);
    if (tagList.length > 0) {
      // WHY: @> is the "contains" operator for arrays, equivalent to MongoDB's $all.
      // GIN index on tags column makes this fast.
      conditions.push(sql`${journals.tags} @> ${tagList}::text[]`);
    }
  }
  if (params.project) conditions.push(eq(journals.project, params.project));
  if (params.userId) conditions.push(eq(journals.userId, params.userId));

  const where = and(...conditions);
  const skip = (params.page - 1) * params.limit;

  const [results, [{ total }]] = await Promise.all([
    db.select()
      .from(journals)
      .where(where)
      .orderBy(desc(journals.updatedAt))
      .offset(skip)
      .limit(params.limit),
    db.select({ total: count() })
      .from(journals)
      .where(where),
  ]);

  const mapped: SearchResult[] = results.map((row) => ({
    id: row.id,
    path: row.path,
    title: row.title,
    summary: row.summary,
    tags: row.tags,
    creator: row.creator,
    updatedAt: row.updatedAt.toISOString(),
    score: 0,
  }));

  return {
    results: mapped,
    total,
    page: params.page,
    limit: params.limit,
    hasMore: skip + params.limit < total,
  };
}

// --- Response Formatting ---

function formatResponse(row: JournalRow): GetContentResponse {
  const sections = (row.sections ?? []) as JournalSection[];
  return {
    id: row.id,
    path: row.path,
    title: row.title,
    summary: row.summary,
    content: row.content,
    sections: sections.map((s) => ({
      heading: s.heading,
      level: s.level,
      index: s.index,
    })),
    tags: row.tags,
    creator: row.creator,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    version: row.version,
  };
}
