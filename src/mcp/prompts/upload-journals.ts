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
                `## Read this first\n\n` +
                `**\`upsert-journal\` is NOT idempotent by path.** Without \`existingId\` it calls create, ` +
                `and create rejects a duplicate \`{user}/{project}/{filename}\` path with a 409 CONFLICT. ` +
                `To update an existing entry you must pass \`existingId\`. The 409 response includes the ` +
                `existing entry's \`id\` in its details, so a conflict tells you exactly what to reuse.\n\n` +
                `**A 409 is expected and safe** when the machine has overlap with what's already on the ` +
                `server. It is not a failure to retry -- it means "this path exists, decide whether to ` +
                `update it". Never report a 409 as a successful upload.\n\n` +
                `## Before uploading: inventory, then diff\n\n` +
                `1. Use \`list-journals\` (with \`project\` and pagination) to enumerate what the server ` +
                `already holds. Do this first -- it is far cheaper than discovering conflicts one upload ` +
                `at a time, and it is the only way to see a large project in full.\n` +
                `2. Find local .md files under ${journalDirectory}${project ? `/${project}` : ""}.\n` +
                `3. Compare local paths against the server inventory. **Normalize line endings before ` +
                `comparing content** (CRLF vs LF makes identical entries look different). For each file:\n` +
                `   - Not on the server: upload it.\n` +
                `   - Present and identical: skip.\n` +
                `   - Present and different: this needs judgment. Fetch the server copy with ` +
                `\`get-journal-content\`, and only overwrite (via \`existingId\`) when the local version is ` +
                `genuinely newer or a superset. If the two are different sessions that collided on the ` +
                `same sequence number, renumber the local one (-01- to -02-) and upload it separately. ` +
                `Do not merge unrelated sessions into one entry to dodge a filename collision.\n\n` +
                `## Uploading\n\n` +
                `For each entry: project name is the directory under the journal root (lowercase), ` +
                `filename must match YYYY-MM-DD-NN-topic.md, and you must supply a one-sentence summary ` +
                `that reads like a search result. Pass \`createdAt\` (ISO 8601) taken from the filename ` +
                `date, or every imported entry will look like it was written today and the corpus loses ` +
                `its chronology.\n\n` +
                `Reuse the established tag vocabulary rather than inventing near-synonyms -- check what ` +
                `existing entries use. Tags are lowercased and de-duplicated server-side.\n\n` +
                `## Scale\n\n` +
                `**For more than a few dozen files, do not read each file into context and call the tool ` +
                `per entry.** A real corpus is megabytes of markdown; that approach is slow and wasteful, ` +
                `and there is no per-file judgment a script can't apply. Use the migration script in the ` +
                `journaling-service repo (\`scripts/migrate-journals.py\`) and reserve this prompt's ` +
                `one-at-a-time flow for small directories or for resolving the conflicts a bulk run ` +
                `reported.\n\n` +
                `## Do not modify the local files\n\n` +
                `Do not write \`<!-- uploaded -->\` markers or any other metadata into the user's journal ` +
                `files. They are the user's data and the offline fallback copy; mutating them creates a ` +
                `second source of truth for sync state that immediately drifts. The server is the record ` +
                `of what has been uploaded -- ask it.\n\n` +
                `## Finally\n\n` +
                `Report counts: uploaded, skipped as already present, conflicts needing a decision, and ` +
                `failures with their error messages.`,
            },
          },
        ],
      };
    },
  );
}
