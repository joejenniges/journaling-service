import type { InferSelectModel } from "drizzle-orm";
import type { journals, journalVersions } from "./db/schema/journals.js";

// --- Drizzle Row Types ---

export type JournalRow = InferSelectModel<typeof journals>;
export type JournalVersionRow = InferSelectModel<typeof journalVersions>;

// --- Core Types ---

export interface JournalSection {
  heading: string;
  level: number;
  content: string;
  index: number;
}

// --- API Request/Response Types ---

export interface SearchParams {
  q: string;
  tags?: string;
  project?: string;
  userId?: string;
  page: number;
  limit: number;
}

export interface SearchResult {
  id: string;
  path: string;
  title: string;
  summary: string;
  tags: string[];
  creator: string;
  updatedAt: string;
  score: number;
}

export interface SearchResponse {
  results: SearchResult[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface GetContentResponse {
  id: string;
  path: string;
  title: string;
  summary: string;
  content: string;
  sections: { heading: string; level: number; index: number }[];
  tags: string[];
  creator: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface UpsertParams {
  project: string;
  filename: string;
  content: string;
  summary: string;
  tags: string[];
  title?: string;
}

export interface ApiError {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

// --- Auth Types ---

export interface UserInfo {
  userId: string;
  email: string;
  domain: string;
}
