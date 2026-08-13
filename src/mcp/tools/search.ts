import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as searchService from "../../services/search.js";

export function registerSearchTool(server: McpServer): void {
  server.registerTool(
    "search-journals",
    {
      title: "Search Journal Entries",
      description:
        "Search for journal entries by title, content, or tags across the organization. " +
        "Returns matching entries with summaries and relevance scores. " +
        "Use this to find relevant context before starting work on a project.",
      inputSchema: {
        query: z.string().describe("Search text - matches against title, content, and summary"),
        tags: z.array(z.string()).optional().describe("Filter by tags, e.g. ['vlms', 'react']"),
        project: z.string().optional().describe("Filter by project name"),
        userId: z.string().optional().describe("Filter by author's username (before the @)"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .default(10)
          .describe("Max results per page (default: 10, max: 100)"),
        page: z
          .number()
          .int()
          .min(1)
          .default(1)
          .describe("1-based page number. Use with limit to walk past the first page of results."),
      },
    },
    async ({ query, tags, project, userId, limit, page }) => {
      const results = await searchService.search({
        q: query,
        tags: tags?.join(","),
        project,
        userId,
        page: page ?? 1,
        limit: limit ?? 10,
      });

      if (results.results.length === 0) {
        return {
          content: [{ type: "text" as const, text: "No journal entries found matching your search." }],
        };
      }

      const formatted = results.results
        .map(
          (r, i) =>
            `${i + 1}. **${r.title}** (id: ${r.id})\n` +
            `   Path: ${r.path}\n` +
            `   Summary: ${r.summary}\n` +
            `   Tags: ${r.tags.join(", ") || "none"}\n` +
            `   By: ${r.creator} | Updated: ${r.updatedAt}`,
        )
        .join("\n\n");

      const shown = (results.page - 1) * results.limit + results.results.length;
      const more =
        shown < results.total
          ? `\n\nShowing ${shown} of ${results.total}. Pass page: ${results.page + 1} for more.`
          : "";

      return {
        content: [
          {
            type: "text" as const,
            text:
              `Found ${results.total} result(s) (showing ${results.results.length} ` +
              `on page ${results.page}):\n\n${formatted}${more}`,
          },
        ],
      };
    },
  );
}
