import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

export function registerUploadJournalsPrompt(server: McpServer): void {
  server.registerPrompt(
    "upload-journals",
    {
      title: "Upload Local Journals",
      description:
        "Sync local journal files to the remote journaling service. " +
        "Scans a local journal directory, reads each markdown file, " +
        "and upserts them to the server via the upsert-journal tool.",
      argsSchema: {
        journalDirectory: z
          .string()
          .describe(
            "Absolute path to the local journal root directory. " +
            "E.g. C:\\repos\\journal",
          ),
        project: z
          .string()
          .optional()
          .describe(
            "Only upload journals for a specific project subdirectory. " +
            "If omitted, uploads all projects found.",
          ),
      },
    },
    async ({ journalDirectory, project }) => {
      const scope = project
        ? `the '${project}' subdirectory of ${journalDirectory}`
        : `all project subdirectories in ${journalDirectory}`;

      return {
        messages: [
          {
            role: "user" as const,
            content: {
              type: "text" as const,
              text:
                `Upload local journal entries from ${scope} to the remote journaling service.\n\n` +
                `## Steps\n\n` +
                `1. Use the Glob tool to find all .md files under ${journalDirectory}${project ? `/${project}` : ""}.\n` +
                `2. For each file found:\n` +
                `   a. Read the file content.\n` +
                `   b. Extract the project name from the directory structure (the folder directly under the journal root).\n` +
                `   c. Extract the filename (e.g. 2026-03-02-01-topic.md).\n` +
                `   d. Extract a title from the first markdown heading, or use the filename.\n` +
                `   e. Write a brief one-sentence summary of the entry.\n` +
                `   f. Call the upsert-journal tool with project, filename, content, summary, and any relevant tags.\n` +
                `   g. After a successful upload, insert a metadata tag at the very top of the local file. ` +
                `The tag should be an HTML comment on the first line in the format:\n` +
                `      \`<!-- uploaded: {path} -->\`\n` +
                `      where {path} is the server path returned by upsert-journal (e.g. \`joe/vlms/2026-03-02-01-topic.md\`).\n` +
                `      If the file already has an \`<!-- uploaded: ... -->\` tag, update it in place rather than adding a second one.\n` +
                `3. Skip any files that already have an \`<!-- uploaded: ... -->\` tag unless the file content below the tag ` +
                `has changed since the last upload (compare against the server version using get-journal-content if needed).\n` +
                `4. Report how many entries were uploaded, how many were skipped (already synced), and any failures.\n\n` +
                `## Important\n\n` +
                `- Use the upsert-journal MCP tool (not the REST API) to upload each entry.\n` +
                `- The upsert-journal tool is idempotent by path -- re-uploading an existing entry updates it.\n` +
                `- Extract meaningful tags from the content (e.g. technology names, ticket numbers, topics).\n` +
                `- The \`<!-- uploaded: ... -->\` tag should NOT be included in the content sent to upsert-journal -- strip it before uploading.\n` +
                `- Process files in parallel where possible for efficiency.`,
            },
          },
        ],
      };
    },
  );
}
