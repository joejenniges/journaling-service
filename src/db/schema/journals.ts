import { sql } from "drizzle-orm";
import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  integer,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
  customType,
} from "drizzle-orm/pg-core";

// --- Custom types ---

const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});

const vector = customType<{ data: number[] }>({
  dataType() {
    return "vector(1536)";
  },
});

// --- Journals table ---

export const journals = pgTable(
  "journals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: varchar("user_id", { length: 255 }).notNull(),
    project: varchar("project", { length: 100 }).notNull(),
    filename: varchar("filename", { length: 200 }).notNull(),
    path: varchar("path", { length: 500 }).notNull(),

    title: varchar("title", { length: 500 }).notNull(),
    summary: text("summary").notNull(),
    content: text("content").notNull(),
    sections: jsonb("sections").$type<{ heading: string; level: number; content: string; index: number }[]>().notNull().default([]),

    tags: text("tags").array().notNull().default([]),
    creator: varchar("creator", { length: 255 }).notNull(),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deleted: boolean("deleted").notNull().default(false),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    version: integer("version").notNull().default(1),

    searchVector: tsvector("search_vector"),
    // WHY: pgvector placeholder for future semantic search / AI agent analysis.
    // Nullable because we don't generate embeddings yet. No index until we do.
    embedding: vector("embedding"),
  },
  (table) => [
    uniqueIndex("unique_path_active").on(table.path).where(sql`deleted = false`),
    index("user_project_updated").on(table.userId, table.project, table.updatedAt),
    index("tags_gin").using("gin", table.tags),
    index("search_vector_gin").using("gin", table.searchVector),
    index("deleted_filter").on(table.deleted),
  ],
);

// --- Journal versions table ---

export const journalVersions = pgTable(
  "journal_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    journalId: uuid("journal_id")
      .notNull()
      .references(() => journals.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    content: text("content").notNull(),
    summary: text("summary").notNull(),
    updatedBy: varchar("updated_by", { length: 255 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("journal_version_lookup").on(table.journalId, table.version),
  ],
);
