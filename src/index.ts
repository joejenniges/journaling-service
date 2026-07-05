import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { OAuth2Client } from "google-auth-library";
import pinoHttpModule from "pino-http";
const pinoHttp = (pinoHttpModule as any).default ?? pinoHttpModule;
import { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } from "@modelcontextprotocol/sdk/server/auth/router.js";
import { config } from "./config.js";
import { connectDb, closeDb } from "./db/connection.js";
import { startCleanup, stopCleanup } from "./db/cleanup.js";
import { apiRouter } from "./routes/index.js";
import { createMcpRouter } from "./mcp/routes.js";
import { notFound, errorHandler } from "./middleware/errors.js";
import { extractUserInfo } from "./middleware/auth.js";
import { GoogleDelegatingOAuthProvider } from "./mcp/auth/provider.js";
import { logger } from "./logger.js";

const app = express();

// --- OAuth provider (shared between auth router and MCP routes) ---

const oauthProvider = new GoogleDelegatingOAuthProvider();
const serverUrl = new URL(config.serverUrl);
const mcpResourceUrl = new URL("/mcp", serverUrl);

// --- Middleware ---

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      "script-src": ["'self'", "https://accounts.google.com"],
      "connect-src": ["'self'", "https://accounts.google.com", "https://oauth2.googleapis.com"],
      "frame-src": ["'self'", "https://accounts.google.com"],
    },
  },
  // WHY: Google OAuth popup uses postMessage to relay tokens back to the parent.
  // COOP same-origin severs the window reference, so the callback never fires.
  crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
}));
app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use(pinoHttp({ logger }));

// --- MCP OAuth endpoints (must be at root per SDK requirement) ---
// Sets up: /authorize, /token, /register, /revoke,
//          /.well-known/oauth-authorization-server,
//          /.well-known/oauth-protected-resource/mcp

app.use(mcpAuthRouter({
  provider: oauthProvider,
  issuerUrl: serverUrl,
  resourceServerUrl: mcpResourceUrl,
  scopesSupported: ["journals:read", "journals:write"],
  resourceName: "Journaling Service",
}));

// --- Google OAuth callback ---
// This is the bridge between Google and our OAuth. Google redirects here after
// the user signs in. We verify the user, then redirect back to the MCP client
// with our own authorization code.

const googleOAuthClient = new OAuth2Client(
  config.googleClientId,
  config.googleClientSecret,
  `${config.serverUrl}/auth/google/callback`,
);

app.get("/auth/google/callback", async (req, res) => {
  try {
    const { code, state } = req.query as { code?: string; state?: string };

    if (!code || !state) {
      res.status(400).send("Missing code or state parameter");
      return;
    }

    // Look up the pending authorization we stored when /authorize was called
    const pending = await oauthProvider.pendingAuthorizations.consume(state);
    if (!pending) {
      res.status(400).send("Invalid or expired state parameter");
      return;
    }

    // Exchange Google's authorization code for tokens
    const { tokens } = await googleOAuthClient.getToken(code);
    if (!tokens.id_token) {
      res.status(500).send("Google did not return an ID token");
      return;
    }

    // Verify the Google ID token and extract user info
    const ticket = await googleOAuthClient.verifyIdToken({
      idToken: tokens.id_token,
      audience: config.googleClientId,
    });
    const payload = ticket.getPayload();
    if (!payload?.email) {
      res.status(500).send("No email in Google token");
      return;
    }

    // Validate domain -- throws AppError if not allowed
    const user = extractUserInfo(payload.email);

    // Generate our own authorization code, associated with this user
    const ourCode = await oauthProvider.codes.create({
      clientId: pending.clientId,
      codeChallenge: pending.codeChallenge,
      redirectUri: pending.redirectUri,
      state: pending.state,
      scopes: pending.scopes,
      resource: pending.resource,
      userEmail: user.email,
    });

    // Redirect back to the MCP client's redirect_uri with our code
    const redirectUrl = new URL(pending.redirectUri);
    redirectUrl.searchParams.set("code", ourCode);
    if (pending.state) {
      redirectUrl.searchParams.set("state", pending.state);
    }

    logger.info({ email: user.email }, "Google OAuth callback: user authenticated");
    res.redirect(redirectUrl.toString());
  } catch (err: any) {
    logger.error({ err }, "Google OAuth callback error");
    if (!res.headersSent) {
      const message = err.statusCode === 403 ? err.message : "Authentication failed";
      res.status(err.statusCode ?? 500).send(message);
    }
  }
});

// --- REST API routes (unchanged, use existing auth middleware) ---

app.use("/api/v1", apiRouter);

// --- MCP routes (now protected by MCP OAuth bearer auth) ---

const resourceMetadataUrl = getOAuthProtectedResourceMetadataUrl(mcpResourceUrl);
app.use("/mcp", createMcpRouter(oauthProvider, resourceMetadataUrl));

// --- React frontend (static files) ---

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.join(__dirname, "../client/dist");
app.use(express.static(clientDist));

// SPA fallback: non-API GET requests return index.html
app.get("/{*splat}", (req, res, next) => {
  if (
    req.path.startsWith("/api/") ||
    req.path.startsWith("/mcp") ||
    req.path.startsWith("/.well-known") ||
    req.path.startsWith("/auth/") ||
    req.path.startsWith("/authorize") ||
    req.path.startsWith("/token") ||
    req.path.startsWith("/register") ||
    req.path.startsWith("/revoke")
  ) {
    return next();
  }
  res.sendFile(path.join(clientDist, "index.html"), (err) => {
    if (err) next(); // Fall through to 404 if client not built
  });
});

// --- Error handling ---

app.use(notFound);
app.use(errorHandler);

// --- Graceful shutdown ---

function shutdown(): void {
  logger.info("Shutting down...");
  stopCleanup();
  closeDb().catch((err) => logger.error({ err }, "Error closing database"));
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

// --- Start ---

async function start(): Promise<void> {
  try {
    await connectDb();
    logger.info("Connected to PostgreSQL");

    startCleanup();

    app.listen(config.port, () => {
      logger.info({ port: config.port }, "Server started (REST + MCP)");
    });
  } catch (err) {
    logger.fatal({ err }, "Failed to start server");
    process.exit(1);
  }
}

start();

export { app };
