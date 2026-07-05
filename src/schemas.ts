import { z } from "zod";
import { LIMITS } from "./constants.js";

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
  tags: z
    .array(z.string().min(1).max(LIMITS.MAX_TAG_LENGTH))
    .max(LIMITS.MAX_TAGS)
    .default([]),
  title: z.string().min(1).max(300).optional(),
});

export const UpdateJournalSchema = UpsertJournalSchema.partial().extend({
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
