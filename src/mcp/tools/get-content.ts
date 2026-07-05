import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as journalService from "../../services/journal.js";

export function registerGetContentTool(server: McpServer): void {
  server.registerTool(
    "get-journal-content",
    {
      title: "Get Journal Content",
      description:
        "Retrieve the full content of a journal entry, or a specific section to reduce context usage. " +
        "Use the section parameter when you only need part of a journal. " +
        "The response includes a table of contents listing all sections.",
      inputSchema: {
        id: z.string().describe("Journal entry ID (from search results)"),
        section: z
          .string()
          .optional()
          .describe("Heading of a specific section to retrieve (case-insensitive)"),
        sectionIndex: z
          .number()
          .int()
          .optional()
          .describe("Section index (0-based) to retrieve instead of by heading"),
      },
    },
    async ({ id, section, sectionIndex }) => {
      const result = await journalService.getContent(id, section, sectionIndex);

      const toc = result.sections
        .map((s) => `${"  ".repeat(s.level - 1)}${s.index}. ${s.heading}`)
        .join("\n");

      const header =
        `**${result.title}**\n` +
        `Path: ${result.path}\n` +
        `Summary: ${result.summary}\n` +
        `Tags: ${result.tags.join(", ") || "none"}\n` +
        `Version: ${result.version} | Updated: ${result.updatedAt}\n` +
        `\nSections:\n${toc}\n` +
        `\n---\n\n`;

      return {
        content: [{ type: "text" as const, text: header + result.content }],
      };
    },
  );
}
