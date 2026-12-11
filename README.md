# Journaling Service

A hosted MCP server for storing and retrieving structured journal entries. Serves both the MCP protocol (for AI agents like Claude Code) and a REST API on a single Express server.

Entries are Markdown documents with automatic section parsing, full-text search, version snapshots, and soft deletes. Authentication is handled via Google OAuth, gated by a Workspace domain and/or an email allowlist.

## Prerequisites

- Node.js 20+
- PostgreSQL 17 with the [pgvector](https://github.com/pgvector/pgvector) extension (the `pgvector/pgvector:pg17` image has it preinstalled)
- Google Cloud project with OAuth 2.0 credentials

## Quick Start

```bash
# Clone and install
git clone <repo-url> journaling-service
cd journaling-service
npm install

# Start PostgreSQL with pgvector (Docker)
docker compose up -d

# Configure environment
cp .env.example .env
# Edit .env with your values (see Configuration below)

# Build and run
npm run build
npm run start

# Or run in dev mode (auto-reload)
npm run dev
```

The server starts on port 3100 by default. Database migrations (in `drizzle/`) run automatically on startup, including `CREATE EXTENSION IF NOT EXISTS vector`.

## Configuration

Copy `.env.example` to `.env` and fill in the values:

```bash
# PostgreSQL connection string (database must allow CREATE EXTENSION vector)
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/journaling-service

# Google OAuth 2.0 credentials (see Google OAuth Setup below)
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret

# Admits every account in this Google Workspace domain. Leave blank for a
# personal/single-user deployment: access then narrows to ADMIN_EMAILS.
# If both are blank, nobody can sign in.
ALLOWED_DOMAIN=example.com

# Comma-separated admin addresses. Admins can view/edit/delete all journals,
# and are the entire allowlist when ALLOWED_DOMAIN is blank.
ADMIN_EMAILS=you@example.com

# Public URL of this server (used for OAuth redirect URIs)
# In production, set to your HTTPS URL
SERVER_URL=https://journal.example.com

# Server port
PORT=3100

# Log level: trace, debug, info, warn, error, fatal
LOG_LEVEL=info
```

### Google OAuth Setup

1. Go to the [Google Cloud Console](https://console.cloud.google.com/).
2. Create a project (or select an existing one). The project does not need to be on the same domain as `ALLOWED_DOMAIN`.
3. Navigate to **APIs & Services > OAuth Consent Screen** from the hamburger menu in the top left.
4. Navigate to **Clients** on the left nav bar. If it prompts for configuring the Google Auth Platform, click **Get Started** and follow these bullet points.
   - If configuring a new app, provide an app name and user support email. Click **Next**.
   - If your Google Cloud org matches `ALLOWED_DOMAIN`: use **Internal** type for **Audience**, otherwise choose external. Click **Next**.
   - Choose contact emails for changes to the project. Click **Next**.
   - Agree to the User Data Policy and then click **Continue**.
5. Navigate back to **Clients** on the left nav bar and click **Create client**. Choose **Web application** as the application type.
6. Add your redirect URI under **Authorized redirect URIs** and **Authorized JavaScript origins**: `https://journal.example.com` (replace with your `SERVER_URL`).
7. Copy the **Client ID** and **Client Secret** into your `.env`.
8. Navigate to **Data Access** on the left nav bar and configure the required scopes by clicking **Add or remove scopes**. Add the following scopes:
   - `.../auth/userinfo.email`
   - `.../auth/userinfo.profile`
   - `openid`

### Development Mode

In development (`NODE_ENV=development`, which is the default), you can bypass OAuth entirely by passing the `X-Dev-User` header:

```bash
curl http://localhost:3100/api/v1/journals/search?q=auth \
  -H "X-Dev-User: alice@example.com"
```

This sets the authenticated user to the email you provide. The address still has to pass the access gates (`ALLOWED_DOMAIN` or `ADMIN_EMAILS`). No Google credentials required for local development.

## Endpoints

### REST API

All REST endpoints require authentication (Bearer token or `X-Dev-User` in dev mode).

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/v1/health` | Health check (includes DB status) |
| `GET` | `/api/v1/journals/search?q=...` | Full-text search |
| `GET` | `/api/v1/journals/:id` | Get journal content |
| `GET` | `/api/v1/journals/:id?section=Heading` | Get a specific section |
| `POST` | `/api/v1/journals` | Create a journal entry |
| `PUT` | `/api/v1/journals/:id` | Update a journal entry |
| `DELETE` | `/api/v1/journals/:id` | Soft-delete a journal entry |

### MCP Protocol

The MCP endpoint is at `/mcp` and implements the [Model Context Protocol](https://modelcontextprotocol.io/) over HTTP with Server-Sent Events.

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/mcp` | Send MCP messages (initialize, tool calls) |
| `GET` | `/mcp` | SSE stream for server-to-client notifications |
| `DELETE` | `/mcp` | Terminate an MCP session |

**Available MCP tools:**

- `search-journals` -- Full-text search across all journal entries
- `get-journal-content` -- Retrieve full content or a specific section
- `upsert-journal` -- Create or update a journal entry
- `delete-journal` -- Soft-delete a journal entry

## Connecting Claude Code

Add the server to your Claude Code MCP configuration (`~/.claude/settings.json`, `.mcp.json`, or `%APPDATA%\Claude\claude_desktop_config.json` on Windows).

### Remote (Production)

Just provide the URL -- no tokens or headers needed. Claude Code handles the OAuth flow automatically:

```json
{
  "mcpServers": {
    "journaling": {
      "type": "url",
      "url": "https://journal.example.com/mcp"
    }
  }
}
```

When Claude Code first connects, it will open a browser window for Google sign-in. After you authenticate, Claude Code stores the token and refreshes it automatically. No manual token management required.

### Local Development

For local development, use the `X-Dev-User` header to bypass OAuth:

```json
{
  "mcpServers": {
    "journaling": {
      "type": "url",
      "url": "http://localhost:3100/mcp",
      "headers": {
        "X-Dev-User": "alice@example.com"
      }
    }
  }
}
```

## MCP Authentication Flow

The server implements the [MCP OAuth 2.1 authorization spec](https://modelcontextprotocol.io/specification/draft/basic/authorization) with Google as the identity provider. The flow works as follows:

1. Client sends `POST /mcp` without a token.
2. Server responds with `401` and a `WWW-Authenticate` header.
3. Client discovers OAuth endpoints via `/.well-known/oauth-protected-resource/mcp` and `/.well-known/oauth-authorization-server`.
4. Client dynamically registers via `POST /register` (RFC 7591) and receives a `client_id`.
5. Client opens a browser to `/authorize` with PKCE parameters.
6. Server redirects the browser to Google for sign-in.
7. Google redirects back to `/auth/google/callback` with an authorization code.
8. Server verifies the Google token, checks the email against `ALLOWED_DOMAIN` / `ADMIN_EMAILS`, and redirects back to the client with its own authorization code.
9. Client exchanges the code at `POST /token` for an access token and refresh token.
10. Client includes `Authorization: Bearer <token>` on all subsequent MCP requests.

Tokens, authorization codes, registered clients, and pending authorizations are stored in PostgreSQL and survive server restarts. Access and refresh tokens both have a 30-day TTL. Expired tokens are rejected on read, and a background task deletes expired rows every 15 minutes.

## MCP Session Lifecycle

1. Client sends `POST /mcp` with an `initialize` message and `Authorization: Bearer` header.
2. Server validates the token, creates an MCP session, and returns a `mcp-session-id` header.
3. Client includes both `Authorization` and `mcp-session-id` headers in all subsequent requests.
4. The authenticated user is bound to the session -- tools that write (upsert, delete) use this identity for ownership checks.
5. Client sends `DELETE /mcp` with the session ID to terminate.

## Journal Entry Format

Entries follow a structured Markdown format:

```markdown
# Auth Token Refresh Design

## Background

We needed to handle token expiry gracefully...

## Decision

Proactive refresh with a 5-minute buffer before expiry...

## Alternatives Considered

- Mutex-based refresh queue
- Retry on 401
```

**Required fields when creating:**

| Field | Description |
|-------|-------------|
| `project` | Lowercase alphanumeric with hyphens (e.g., `vlms`, `ai-debug-tool`) |
| `filename` | Must match `YYYY-MM-DD-NN-topic.md` format (e.g., `2026-02-11-01-auth-design.md`) |
| `content` | Full Markdown content (max 500KB) |
| `summary` | One-sentence summary (max 500 chars) |

**Optional fields:**

| Field | Description |
|-------|-------------|
| `tags` | Array of strings for categorization (max 20 tags) |
| `title` | Explicit title; if omitted, extracted from the first `#` heading |

Entries are stored at the path `{userId}/{project}/{filename}`. Duplicate active paths are rejected.

## Search

Full-text search uses PostgreSQL `tsvector` with a GIN index. The search vector is computed on write with weighted fields:

| Field | Weight |
|-------|--------|
| `title` | A (highest) |
| `summary` | B |
| section headings | C |
| `content` | D (lowest) |

Queries are parsed with `websearch_to_tsquery`, so Google-style syntax works: `"quoted phrases"`, `OR`, and `-negation`. Results are ranked with `ts_rank_cd`.

Search supports filtering by `tags` (entries must have all given tags), `project`, and `userId`.

Each journal row also has a nullable `embedding vector(1536)` column (pgvector) reserved for future semantic search. Nothing populates it yet.

## Version History

Every update snapshots the previous content and summary to the `journal_versions` table before applying changes. The `version` field increments on each update. This provides cheap insurance against accidental overwrites by AI agents.

## Production Deployment

### Docker

```bash
docker build -t journaling-service .
docker run -p 3100:3100 \
  -e DATABASE_URL=postgresql://user:pass@your-pg-host:5432/journaling-service \
  -e GOOGLE_CLIENT_ID=your-client-id \
  -e GOOGLE_CLIENT_SECRET=your-secret \
  -e ALLOWED_DOMAIN=example.com \
  -e ADMIN_EMAILS=you@example.com \
  -e SERVER_URL=https://journal.example.com \
  -e NODE_ENV=production \
  journaling-service
```

### HTTPS

The server itself runs HTTP. For production, put it behind a reverse proxy (nginx, Caddy, ALB) that terminates TLS. MCP clients expect HTTPS for remote servers.

### Database

Any PostgreSQL 17 with pgvector available works (self-hosted `pgvector/pgvector:pg17`, or a managed Postgres that offers the `vector` extension, such as RDS or Cloud SQL). The database user needs permission to run `CREATE EXTENSION vector` on first startup, or the extension must be created ahead of time. Migrations run in-process on startup, which assumes a single instance.

If you switch an existing Postgres data directory to the pgvector image, check for a glibc collation version change and reindex if Postgres warns about it.

## Scripts

| Script | Description |
|--------|-------------|
| `npm run dev` | Run backend + frontend together (ports 3100 + 5173) |
| `npm run dev:server` | Backend only with auto-reload (port 3100) |
| `npm run dev:client` | Vite frontend only (port 5173, proxies `/api` to 3100) |
| `npm run build` | Build client + server for production |
| `npm run build:server` | Build server only |
| `npm run build:client` | Build client only |
| `npm start` | Run compiled output (serves UI + API on port 3100) |
| `npm test` | Run tests (needs PostgreSQL with pgvector; set `TEST_DATABASE_URL`) |
| `npm run test:watch` | Run tests in watch mode |

### Frontend Environment

Copy `client/.env.example` to `client/.env` and set `VITE_GOOGLE_CLIENT_ID` to your Google OAuth Client ID (same one used by the backend). This is required for the Google Sign-In button to work in the web UI.

## Setting Up Claude Code Integration

This section explains how to configure Claude Code to use the journaling service as an MCP server, with automatic fallback to the local filesystem if the server is unreachable.

### Step 1: Add the MCP Server

Add the journaling server to your project's `.mcp.json` (checked into git, shared with your team):

```json
{
  "mcpServers": {
    "journaling": {
      "type": "url",
      "url": "https://journal.example.com/mcp"
    }
  }
}
```

Or add it via the CLI:

```bash
# Project scope (creates .mcp.json, share with team via git)
claude mcp add --transport http journaling https://journal.example.com/mcp --scope project

# User scope (personal, available across all projects)
claude mcp add --transport http journaling https://journal.example.com/mcp --scope user
```

On first connection, Claude Code opens a browser for Google sign-in. After authentication, tokens are stored and refreshed automatically for 30 days.

For local development with the dev server, use the `X-Dev-User` header to skip OAuth:

```json
{
  "mcpServers": {
    "journaling": {
      "type": "url",
      "url": "http://localhost:3100/mcp",
      "headers": {
        "X-Dev-User": "alice@example.com"
      }
    }
  }
}
```

### Step 2: Add Journaling Instructions to CLAUDE.md

Copy the journaling instructions from [`docs/claude-md-snippet.md`](docs/claude-md-snippet.md) into your project's `CLAUDE.md`. Before pasting, replace the two placeholders:

| Placeholder | Replace With | Example |
|------------|--------------|---------|
| `{JOURNAL_SERVER_URL}` | Your journaling service URL | `https://journal.example.com` |
| `{LOCAL_JOURNAL_PATH}` | Local directory for fallback | `~/journal` or `C:\repos\myproject\journal` |

The snippet instructs Claude Code to:
- **Read recent journal entries at session start** for context continuity across sessions
- **Write journal entries** when making decisions, hitting surprises, or finishing work
- **Capture the WHY** behind decisions, not just what was done
- **Fall back to local files** if the MCP server is unreachable, and warn the user

### Step 3: Verify

Start a new Claude Code session in your project. Claude should:

1. Search for recent journal entries (you'll see the `search-journals` MCP tool call)
2. Summarize what was done in the last session
3. Begin journaling as it works

If the MCP server is down, Claude will tell you it's falling back to local files at the path you configured.

### How It Works

The CLAUDE.md instructions teach Claude Code to use four MCP tools:

| Tool | Purpose |
|------|---------|
| `search-journals` | Find recent entries, search by keyword/tag/project |
| `get-journal-content` | Read a full entry or a specific section |
| `upsert-journal` | Create or update entries (idempotent by path) |
| `delete-journal` | Soft-delete an entry (prefer updating instead) |

Journal entries are Markdown files organized by user and project: `{userId}/{project}/{YYYY-MM-DD-NN-topic.md}`. Section-level retrieval is supported to minimize context window usage -- Claude can request just the section it needs instead of the full document.

### Customizing the Instructions

The snippet in `docs/claude-md-snippet.md` is opinionated about journaling style (capturing WHY, preventing regression, etc.). Feel free to trim or modify it for your team's needs. The critical parts to keep are:

- The **Connection** section (MCP tools + fallback behavior)
- The **At session start** behavior (read recent entries for context)
- The **File Naming** convention (tools expect `YYYY-MM-DD-NN-topic.md` format)
