import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { UserInfo } from "../types.js";
import { registerSearchTool } from "./tools/search.js";
import { registerListTool } from "./tools/list.js";
import { registerGetContentTool } from "./tools/get-content.js";
import { registerUpsertTool } from "./tools/upsert.js";
import { registerDeleteTool } from "./tools/delete.js";
import { registerUploadJournalsPrompt } from "./prompts/upload-journals.js";
import { SERVER_INSTRUCTIONS } from "./instructions.js";

/**
 * Create an McpServer instance with all tools and prompts registered.
 * The UserInfo is bound at session creation time and captured via closure
 * by tools that need it (upsert, delete).
 */
export function createMcpServer(user: UserInfo): McpServer {
  const server = new McpServer(
    {
      name: "journaling-service",
      version: "1.0.0",
    },
    { instructions: SERVER_INSTRUCTIONS }
  );

  const getUser = () => user;

  // Read-only tools don't need user context
  registerSearchTool(server);
  registerListTool(server);
  registerGetContentTool(server);

  // Write tools need user context for ownership
  registerUpsertTool(server, getUser);
  registerDeleteTool(server, getUser);

  // Prompts (discoverable by clients as commands)
  registerUploadJournalsPrompt(server);

  return server;
}
