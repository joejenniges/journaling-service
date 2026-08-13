import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as journalService from "../../services/journal.js";

/**
 * WHY this exists separately from search-journals: search requires a non-empty
 * query, so there was no way to ask "what is in this project?" over MCP. With
 * 206 entries in a single project, an agent could not build the path inventory
 * that the migration runbook tells it to diff against -- it had to either
 * guess search terms or attempt every upload and read the conflicts. The REST
 * layer already supported unfiltered listing with pagination; only the MCP
 * surface was missing it.
 */
export function registerListTool(server: McpServer): void {
  server.registerTool(
    "list-journals",
    {
      title: "List Journal Entries",
      description:
        "List journal entries without a search query, newest first. " +
        "Use this to enumerate everything in a project -- for example to build " +
        "an inventory of existing paths before bulk-uploading, or to see recent " +
        "activity. Supports pagination via page/limit. " +
        "Use search-journals instead when you have search terms.",
      inputSchema: {
        project: z.string().optional().describe("Filter by project name"),
        tags: z.array(z.string()).optional().describe("Filter by tags, e.g. ['vlms', 'react']"),
        userId: z.string().optional().describe("Filter by author's username (before the @)"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .default(20)
          .describe("Max results per page (default: 20, max: 100)"),
        page: z.number().int().min(1).default(1).describe("1-based page number"),
      },
    },
    async ({ project, tags, userId, limit, page }) => {
      const results = await journalService.listJournals({
        tags: tags?.join(","),
        project,
        userId,
        page: page ?? 1,
        limit: limit ?? 20,
      });

      if (results.results.length === 0) {
        return {
          content: [{ type: "text" as const, text: "No journal entries found." }],
        };
      }

      // Deliberately terser than search output: enumeration is usually about
      // paths and ids, and dumping 100 full summaries wastes the caller's
      // context on exactly the operation that fetches the most rows.
      const formatted = results.results
        .map((r) => `- ${r.path}\n  id: ${r.id} | ${r.title} | updated ${r.updatedAt}`)
        .join("\n");

      const shown = (results.page - 1) * results.limit + results.results.length;
      const more = results.hasMore
        ? `\n\nShowing ${shown} of ${results.total}. Pass page: ${results.page + 1} for more.`
        : `\n\nShowing all ${results.total}.`;

      return {
        content: [
          {
            type: "text" as const,
            text: `${results.total} entr${results.total === 1 ? "y" : "ies"}:\n\n${formatted}${more}`,
          },
        ],
      };
    },
  );
}
