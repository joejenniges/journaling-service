import { eq, and, sql, count } from "drizzle-orm";
import type { SearchQuery } from "../schemas.js";
import type { SearchResponse, SearchResult } from "../types.js";
import { journals } from "../db/schema/index.js";
import { getDb } from "../db/connection.js";

// WHY: websearch_to_tsquery over plainto_tsquery -- supports Google-style search syntax
// (quoted phrases, OR, -negation) which is more intuitive for users. Free upgrade over
// MongoDB's basic text search that only supported word-level matching.

export async function search(params: SearchQuery): Promise<SearchResponse> {
  const db = getDb();

  const tsquery = sql`websearch_to_tsquery('english', ${params.q})`;
  const conditions = [
    sql`${journals.searchVector} @@ ${tsquery}`,
    eq(journals.deleted, false),
  ];

  if (params.tags) {
    const tagList = params.tags.split(",").map((t) => t.trim()).filter(Boolean);
    if (tagList.length > 0) {
      conditions.push(sql`${journals.tags} @> ${tagList}::text[]`);
    }
  }

  if (params.project) {
    conditions.push(eq(journals.project, params.project));
  }

  if (params.userId) {
    conditions.push(eq(journals.userId, params.userId));
  }

  const where = and(...conditions);
  const skip = (params.page - 1) * params.limit;
  const rank = sql<number>`ts_rank_cd(${journals.searchVector}, ${tsquery})`;

  const [results, [{ total }]] = await Promise.all([
    db.select({
      id: journals.id,
      path: journals.path,
      title: journals.title,
      summary: journals.summary,
      tags: journals.tags,
      creator: journals.creator,
      updatedAt: journals.updatedAt,
      score: rank,
    })
      .from(journals)
      .where(where)
      .orderBy(sql`${rank} DESC`)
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
    score: row.score ?? 0,
  }));

  return {
    results: mapped,
    total,
    page: params.page,
    limit: params.limit,
    hasMore: skip + params.limit < total,
  };
}
