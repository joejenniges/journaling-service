import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { UserInfo } from "../../types.js";
import * as journalService from "../../services/journal.js";

export function registerDeleteTool(server: McpServer, getUser: () => UserInfo): void {
  server.registerTool(
    "delete-journal",
    {
      title: "Delete Journal Entry",
      description:
        "Soft-delete a journal entry. USE THIS AS A LAST RESORT. " +
        "Prefer updating entries with corrections rather than deleting them. " +
        "Only delete entries that are completely outdated, factually wrong, or duplicates. " +
        "Deleted entries can potentially be recovered by an administrator.",
      inputSchema: {
        id: z.string().describe("ID of the journal entry to delete"),
        reason: z
          .string()
          .describe("Reason for deletion - this is logged for audit purposes"),
      },
    },
    async ({ id, reason }) => {
      const user = getUser();
      await journalService.deleteJournal(id, user);

      return {
        content: [
          {
            type: "text" as const,
            text: `Journal entry ${id} has been soft-deleted.\nReason: ${reason}`,
          },
        ],
      };
    },
  );
}
