import { z } from "zod";
import { LIMITS } from "./constants.js";

/**
 * WHY normalize tags on write: tags are the corpus-wide filtering axis, and
 * every writer is a different agent on a different machine deriving them
 * independently. `Docker` and `docker`, or `bug fix` and `bug-fix`, coexist
 * silently and make tag filters return partial results with no error anywhere.
 * Prose instructions can't enforce a shared vocabulary across independent
 * sessions; normalizing at the boundary can. Note the read path already
 * trimmed incoming filter values, so writes were the asymmetric half.
 *
 * Deliberately mechanical only -- lowercase, collapse whitespace to hyphens,
 * dedupe. No synonym folding: mapping `tests` to `testing` is a judgment call
 * that belongs with the author, not silently in a validator.
 */
export function normalizeTagList(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const t = raw.trim().toLowerCase().replace(/\s+/g, "-");
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

const normalizedTags = z
  .array(z.string().min(1).max(LIMITS.MAX_TAG_LENGTH))
  .max(LIMITS.MAX_TAGS)
  .default([])
  .transform(normalizeTagList);

// --- Search ---

export const SearchQuerySchema = z.object({
  q: z.string().min(1).max(500),
  tags: z.string().optional(),
  project: z.string().optional(),
  userId: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

// --- Get Content ---

export const GetContentParamsSchema = z.object({
  id: z.string().min(1),
});

export const GetContentQuerySchema = z.object({
  section: z.string().optional(),
  sectionIndex: z.coerce.number().int().optional(),
});

// --- Upsert ---

export const UpsertJournalSchema = z.object({
  project: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9][a-z0-9-]*$/, "Project must be lowercase alphanumeric with hyphens"),
  filename: z
    .string()
    .min(1)
    .max(200)
    .regex(
      /^\d{4}-\d{2}-\d{2}-\d{2}-.+\.md$/,
      "Filename must match YYYY-MM-DD-NN-topic.md format",
    ),
  content: z.string().min(1).max(LIMITS.MAX_CONTENT_SIZE),
  summary: z.string().min(1).max(LIMITS.MAX_SUMMARY_LENGTH),
  tags: normalizedTags,
  title: z.string().min(1).max(300).optional(),
  // WHY: without this, a bulk import stamps every entry with now() and six
  // months of chronology collapses into one afternoon -- "recent entries" is
  // the most common query at session start. The only alternative was a raw
  // SQL UPDATE after import, which forced DB access into a migration that
  // otherwise only needs the API. Timestamps touch neither search_vector nor
  // sections, so honouring a supplied value is safe in a way a raw insert
  // is not. Create only: updates keep server-controlled timestamps.
  createdAt: z.coerce.date().optional(),
});

// createdAt is omitted deliberately: it exists to preserve real chronology
// during an import, not to let any later edit rewrite when the work happened.
export const UpdateJournalSchema = UpsertJournalSchema.omit({ createdAt: true })
  .partial()
  .extend({
    content: z.string().min(1).max(LIMITS.MAX_CONTENT_SIZE).optional(),
    summary: z.string().min(1).max(LIMITS.MAX_SUMMARY_LENGTH).optional(),
  });

// --- Delete ---

export const DeleteParamsSchema = z.object({
  id: z.string().min(1),
});

// --- List (no search query required) ---

export const ListJournalsSchema = z.object({
  tags: z.string().optional(),
  project: z.string().optional(),
  userId: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type SearchQuery = z.infer<typeof SearchQuerySchema>;
export type ListJournals = z.infer<typeof ListJournalsSchema>;
export type UpsertJournal = z.infer<typeof UpsertJournalSchema>;
export type UpdateJournal = z.infer<typeof UpdateJournalSchema>;
