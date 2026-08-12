# Journaling Service - Project Configuration

## Project Structure

Single TypeScript package serving REST, MCP, and a React frontend on one Express app.

```
client/                   # React frontend (Vite + Tailwind CSS v4)
  src/
    main.tsx              # React root + Google OAuth provider
    App.tsx               # Route definitions (React Router)
    auth.tsx              # Auth context (Google Sign-In, token storage)
    api.ts                # Fetch wrapper with Bearer auth
    types.ts              # TypeScript types (mirrors backend responses)
    pages/                # Login, Dashboard, JournalView, JournalEdit, Search, AdminJournals
    components/           # Layout, JournalCard, MarkdownView, ProtectedRoute, Pagination
src/
  index.ts              # Express app entry point (REST + MCP)
  config.ts             # Environment configuration
  logger.ts             # Pino logger
  types.ts              # TypeScript interfaces (Drizzle inferred types + API types)
  schemas.ts            # Zod validation schemas
  constants.ts          # Limits, error codes
  db/
    connection.ts       # pg Pool + Drizzle client + auto-migrate
    cleanup.ts          # Periodic TTL cleanup (replaces MongoDB TTL indexes)
    schema/
      index.ts          # Re-export barrel
      journals.ts       # journals + journal_versions table definitions
      oauth.ts          # OAuth tables (clients, codes, tokens, pending auths)
  middleware/            # Auth (Google OAuth), validation, error handling
  routes/               # REST API routes (/api/v1)
  services/             # Business logic (journal CRUD, search)
  mcp/                  # MCP protocol layer
    server.ts           # McpServer factory (binds user via closure)
    routes.ts           # HTTP transport (POST/GET/DELETE /mcp) with bearer auth
    auth/               # MCP OAuth 2.1 (Google delegation)
      provider.ts       # OAuthServerProvider -- redirects to Google, issues our tokens
      store.ts          # PostgreSQL-backed stores for clients, codes, tokens
    tools/              # MCP tools calling services directly
drizzle/                # Generated SQL migration files (drizzle-kit)
drizzle.config.ts       # Drizzle Kit configuration
```

## Development

```bash
# Start PostgreSQL (with pgvector)
docker compose up -d

# Build everything (client + server)
npm run build

# Dev mode backend (port 3100)
npm run dev

# Dev mode frontend (port 5173, proxies /api to 3100)
npm run dev:client

# Tests (requires PostgreSQL running)
npm test

# Drizzle schema management
npm run db:generate    # Generate migration SQL from schema changes
npm run db:push        # Push schema directly (dev only)
npm run db:studio      # Open Drizzle Studio GUI
```

The server runs on port 3100 (configurable via `PORT` env var). In development, run backend and Vite client in separate terminals. The Vite dev server proxies `/api` to the backend.

For REST API dev, pass an `X-Dev-User: <email>` header to bypass Google OAuth -- the address still has to pass the allowlist (see Access control below), so use one from `ADMIN_EMAILS`. For the React UI, set `VITE_GOOGLE_CLIENT_ID` to enable Google Sign-In.

Tests need a PostgreSQL with **pgvector** (migration 0000 declares `embedding vector(1536)`). The shared dev container at `~/repos/shared-postgres` runs `pgvector/pgvector:pg17`:

```bash
TEST_DATABASE_URL="postgresql://dev:dev@localhost:5432/journaling-service-test" npm test
```

## Access control

Two independent gates, both checked in `extractUserInfo` (`src/middleware/auth.ts`):

- `ALLOWED_DOMAIN` admits every account in one Google Workspace domain.
- `ADMIN_EMAILS` admits specific addresses, and those users also bypass ownership checks.

Leaving `ALLOWED_DOMAIN` blank narrows access to `ADMIN_EMAILS` alone -- the single-user deployment shape (a personal gmail account has no domain worth gating on). With both blank nobody can sign in; that is deliberate, so an unconfigured server is never open to every Google account. Emails are lowercased before every comparison, since Google echoes back whatever casing was typed and `userId` is derived from the local part.

`provider.ts` only sends Google's `hd` parameter when `ALLOWED_DOMAIN` is set -- sending it on a gmail deployment would make sign-in impossible.

## Deployment

Live at https://journal.jennig.es on the mva-manager VPS, port 3400, sharing that server's postgres. See `DEPLOY.md`.

**Endpoints:**
- Web UI: `http://localhost:3100/` (or `http://localhost:5173/` in Vite dev)
- REST API: `http://localhost:3100/api/v1/journals/*`
- User info: `http://localhost:3100/api/v1/me`
- MCP protocol: `http://localhost:3100/mcp`
- Health check: `http://localhost:3100/api/v1/health`
- OAuth discovery: `http://localhost:3100/.well-known/oauth-authorization-server`
- Resource metadata: `http://localhost:3100/.well-known/oauth-protected-resource/mcp`

## Key Architecture Decisions

- **PostgreSQL with Drizzle ORM** over MongoDB: Relational joins for future journal-to-journal relationships, `tsvector` weighted full-text search, and pgvector for future embedding-based semantic search -- all in one database. Migrated from MongoDB native driver while the service was young with only test data.
- **pgvector extension**: `embedding vector(1536)` column on journals table is nullable placeholder. No index until we implement actual embedding generation. Uses `pgvector/pgvector:pg17` Docker image with extension pre-installed.
- **tsvector computed in application**: All writes go through `createJournal()`/`updateJournal()`, so computing the weighted search vector there keeps logic visible and testable. A PG trigger would be harder to debug and couldn't easily extract section headings from JSONB.
- **websearch_to_tsquery**: Supports Google-style search syntax (quoted phrases, OR, -negation). Free upgrade over MongoDB's basic text search.
- **Tags as text[] with GIN index**: `@>` operator gives us MongoDB's `$all` equivalent. No junction table needed -- tags are small arrays, never queried independently.
- **15-minute cleanup interval**: Replaces MongoDB TTL indexes. Application code already rejects expired tokens on read. Cleanup just prevents unbounded row growth.
- **Auto-migration on startup**: `migrate()` runs in `connectDb()`. Fine for single-instance. For multi-instance deployments, split to a separate CLI step.
- **Express 5** over Fastify: MCP SDK auth middleware is Express-native
- **Single server** for REST + MCP: Eliminates the HTTP proxy layer that existed when MCP was a separate package. MCP tools call the service layer directly.
- **Soft delete**: Rows marked as deleted, not removed. Recoverable.
- **Version snapshots**: Previous content saved to `journal_versions` table before each update
- **Section parsing**: Markdown headings parsed into a `sections` JSONB array on write for section-level retrieval
- **Session-level MCP auth**: User authenticated on session creation, bound to McpServer via closure. Subsequent requests on that session reuse the auth.
- **MCP OAuth 2.1 with Google delegation**: Server acts as its own OAuth authorization server. The /authorize endpoint redirects to Google; after sign-in, Google calls back and we issue our own tokens. This enables the browser-based OAuth flow that MCP clients like Claude Code use -- just provide the URL, no manual token management.
- **PostgreSQL token storage**: OAuth tokens, auth codes, registered clients, and pending authorizations are persisted in PostgreSQL tables. Periodic cleanup task handles expired row removal. Tokens survive server restarts. Access and refresh tokens both have 30-day TTL.
- **React frontend served by Express**: `client/dist/` served as static files with SPA fallback. Single deployment, single port. Vite dev server with proxy for development.
- **Admin role via env var**: `ADMIN_EMAILS` comma-separated list. Admins can view/edit/delete all users' journals. Ownership check bypassed in service layer when `isAdmin=true`.
