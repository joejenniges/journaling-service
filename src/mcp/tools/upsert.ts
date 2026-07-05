import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { UserInfo } from "../../types.js";
import * as journalService from "../../services/journal.js";

export function registerUpsertTool(server: McpServer, getUser: () => UserInfo): void {
  server.registerTool(
    "upsert-journal",
    {
      title: "Upload or Update Journal Entry",
      description:
        "Create a new journal entry or update an existing one. " +
        "Entries are stored under your username automatically. " +
        "Use the search tool first to check if an entry already exists for the topic. " +
        "Filenames must follow the YYYY-MM-DD-NN-topic.md format. " +
        "Include meaningful tags for discoverability.",
      inputSchema: {
        project: z
          .string()
          .describe("Project name (lowercase, hyphens ok). E.g. 'vlms', 'ai-debug-tool'"),
        filename: z
          .string()
          .describe(
            "Filename in YYYY-MM-DD-NN-topic.md format. NN is a sequence number for the day.",
          ),
        content: z.string().describe("Full markdown content of the journal entry"),
        summary: z
          .string()
          .describe("Brief one-sentence summary of what this entry covers (max 500 chars)"),
        tags: z
          .array(z.string())
          .optional()
          .describe("Tags for categorization, e.g. ['vlms', 'auth', 'bug-fix']"),
        title: z
          .string()
          .optional()
          .describe("Title for the entry. If omitted, extracted from the first markdown heading."),
        existingId: z
          .string()
          .optional()
          .describe("ID of an existing entry to update. Omit to create a new entry."),
      },
    },
    async ({ project, filename, content, summary, tags, title, existingId }) => {
      const user = getUser();

      let result;
      if (existingId) {
        result = await journalService.updateJournal(
          existingId,
          { project, filename, content, summary, tags, title },
          user,
        );
      } else {
        result = await journalService.createJournal(
          { project, filename, content, summary, tags: tags ?? [], title },
          user,
        );
      }

      const action = existingId ? "Updated" : "Created";

      return {
        content: [
          {
            type: "text" as const,
            text:
              `${action} journal entry successfully.\n\n` +
              `ID: ${result.id}\n` +
              `Path: ${result.path}\n` +
              `Title: ${result.title}\n` +
              `Version: ${result.version}`,
          },
        ],
      };
    },
  );
}
