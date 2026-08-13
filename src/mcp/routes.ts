import { Router } from "express";
import type { Request, Response, NextFunction } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import { randomUUID } from "node:crypto";
import { createMcpServer } from "./server.js";
import type { GoogleDelegatingOAuthProvider } from "./auth/provider.js";
import type { UserInfo } from "../types.js";
import { config } from "../config.js";
import { logger } from "../logger.js";

// Track active transports by session ID
const transports: Record<string, StreamableHTTPServerTransport> = {};

/**
 * Creates the MCP router with bearer auth from the shared OAuth provider.
 *
 * In development mode, the X-Dev-User header bypasses OAuth and constructs
 * a synthetic AuthInfo for the request. This lets you test MCP without
 * running the full Google OAuth flow.
 */
export function createMcpRouter(
  provider: GoogleDelegatingOAuthProvider,
  resourceMetadataUrl: string,
): Router {
  const router = Router();

  // Auth middleware: bearer auth with dev bypass
  const bearerAuth = requireBearerAuth({ verifier: provider, resourceMetadataUrl });

  router.use((req: Request, res: Response, next: NextFunction) => {
    // Dev bypass: if development mode and X-Dev-User header present, skip OAuth
    if (config.nodeEnv === "development" && req.headers["x-dev-user"] && !req.headers.authorization) {
      const email = req.headers["x-dev-user"] as string;
      const [userId, domain] = email.split("@");
      req.auth = {
        token: "dev-bypass",
        clientId: "dev-client",
        scopes: ["journals:read", "journals:write"],
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        extra: { email, userId, domain: domain || "" },
      } satisfies AuthInfo;
      next();
      return;
    }
    bearerAuth(req, res, next);
  });

  // Extract UserInfo from the verified token's extra field
  function getUserFromAuth(req: Request): UserInfo {
    const extra = req.auth?.extra as { email: string; userId: string; domain: string } | undefined;
    if (!extra?.email) {
      return { userId: "unknown", email: "", domain: "" };
    }
    return { userId: extra.userId, email: extra.email, domain: extra.domain };
  }

  // POST /mcp - main MCP message channel
  router.post("/", async (req: Request, res: Response) => {
    const sessionId = req.headers["mcp-session-id"] as string | undefined;

    try {
      if (sessionId && transports[sessionId]) {
        // Existing session -- reuse transport (user was authenticated by middleware)
        await transports[sessionId].handleRequest(req, res, req.body);
      } else if (!sessionId) {
        // New session: user already authenticated by middleware above
        const user = getUserFromAuth(req);

        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (id) => {
            transports[id] = transport;
          },
        });

        transport.onclose = () => {
          if (transport.sessionId) {
            delete transports[transport.sessionId];
          }
        };

        const server = createMcpServer(user);
        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
      } else {
        // Session ID provided but not in the transport map.
        //
        // WHY 404 and not 400: transports live in process memory, so every
        // restart (any redeploy) drops all sessions while clients keep caching
        // their session id. The MCP spec says an unrecognized Mcp-Session-Id
        // gets 404, which is the signal a client uses to silently
        // re-initialize. Returning 400 made clients surface "Invalid or
        // expired session" to the user instead of reconnecting -- it reads
        // like an auth failure when the credentials are perfectly good.
        res.status(404).json({
          jsonrpc: "2.0",
          error: {
            code: -32001,
            message:
              "Unknown MCP session -- the server has no transport for this " +
              "Mcp-Session-Id (sessions do not survive a server restart). " +
              "Re-initialize to obtain a new session; re-authentication is not required.",
          },
          id: null,
        });
      }
    } catch (err: any) {
      logger.error({ err }, "MCP POST error");
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        });
      }
    }
  });

  // GET /mcp - SSE streams for server-to-client notifications
  router.get("/", async (req: Request, res: Response) => {
    const sessionId = req.headers["mcp-session-id"] as string | undefined;
    if (!sessionId || !transports[sessionId]) {
      // 404 for an unknown session (see the POST handler) so the client knows
      // to re-initialize rather than treating it as an auth problem; 400 only
      // when no session id was supplied at all.
      res.status(sessionId ? 404 : 400).json({
        error: sessionId
          ? "Unknown MCP session -- re-initialize to obtain a new one."
          : "Missing Mcp-Session-Id header",
      });
      return;
    }
    await transports[sessionId].handleRequest(req, res);
  });

  // DELETE /mcp - session termination
  router.delete("/", async (req: Request, res: Response) => {
    const sessionId = req.headers["mcp-session-id"] as string | undefined;
    if (!sessionId || !transports[sessionId]) {
      // 404 for an unknown session (see the POST handler) so the client knows
      // to re-initialize rather than treating it as an auth problem; 400 only
      // when no session id was supplied at all.
      res.status(sessionId ? 404 : 400).json({
        error: sessionId
          ? "Unknown MCP session -- re-initialize to obtain a new one."
          : "Missing Mcp-Session-Id header",
      });
      return;
    }
    await transports[sessionId].handleRequest(req, res);
  });

  return router;
}
