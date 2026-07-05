export interface UserInfo {
  userId: string;
  email: string;
  domain: string;
  isAdmin: boolean;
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

export interface ListResponse {
  results: SearchResult[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface JournalDetail {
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

export interface JournalInput {
  project: string;
  filename: string;
  content: string;
  summary: string;
  tags?: string[];
  title?: string;
}
