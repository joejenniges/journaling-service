# Deploying journaling-service

Target: the mva-manager VPS (`gunfighterj@149.248.59.101`, nginx + certbot
already set up). Public URL: https://journal.jennig.es.

The service does **not** run its own postgres in production — it uses
mva-manager's postgres container (service `postgres` on the
`mva-manager_default` docker network) with its own `journaling` database,
the same arrangement blanket uses.

**Port 3400.** 3100 is mva-app, 3200 is blanket-app, 3300 is uploader. The
app's own default is 3100, so `PORT` in the compose file is load-bearing —
dropping it would collide with mva.

## Prerequisite: pgvector on the shared postgres

`connectDb()` runs `CREATE EXTENSION IF NOT EXISTS vector` and migration 0000
declares `embedding vector(1536)`, so the shared postgres must have pgvector.
mva-manager's compose now uses `pgvector/pgvector:pg17` instead of stock
`postgres:17` — same upstream Postgres 17 image with the extension compiled
in, so the existing data volume is used as-is. Recreating that container
restarts mva-app, blanket-app and uploader alongside it.

## One-time server setup

```bash
ssh gunfighterj@149.248.59.101
git clone <repo> ~/journaling-service && cd ~/journaling-service

# .env (never committed):
#   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET  - Google OAuth web client
#   ADMIN_EMAILS                             - the entire allowlist (see below)
#   SERVER_URL=https://journal.jennig.es
#   POSTGRES_USER / POSTGRES_PASS            - mva-manager postgres credentials
cp .env.example .env && $EDITOR .env

# Create the journaling database inside mva's postgres (once)
sudo docker exec mva-postgres createdb -U postgres journaling

# Nginx site (cert is managed by certbot --nginx and auto-renews)
sudo cp deploy/nginx-journal.jennig.es.conf /etc/nginx/sites-available/journal.jennig.es
sudo ln -s /etc/nginx/sites-available/journal.jennig.es /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d journal.jennig.es   # if cert not already issued

sudo docker compose -f docker-compose.prod.yml up -d --build
```

### Google OAuth client

Reuses the same Google client as mva-manager and blanket. Two entries must be
added to it, and they are different things:

- Authorized **JavaScript origin**: `https://journal.jennig.es` — for the
  browser Sign-In button on the web UI.
- Authorized **redirect URI**: `https://journal.jennig.es/auth/google/callback`
  — for the MCP OAuth flow, which is a server-side code exchange. Missing this
  produces `redirect_uri_mismatch` when an MCP client authorizes, and the web
  UI keeps working fine, so it is easy to miss until you wire up Claude Code.

### Access control

`ALLOWED_DOMAIN` admits an entire Google Workspace domain and is **blank**
here — this is a single-user deployment on a personal gmail account. Access
is exactly the addresses in `ADMIN_EMAILS`. If both are blank nobody can sign
in (deliberate: an unconfigured server must not be open to every Google
account). The compose file pins `ALLOWED_DOMAIN: ""` explicitly so a stray
value in the environment cannot widen access.

## Deploy updates

```bash
ssh gunfighterj@149.248.59.101
cd ~/journaling-service && git pull
sudo docker compose -f docker-compose.prod.yml up -d --build
```

Migrations run automatically at app startup (drizzle migrator).

## Gotchas

- `drizzle/meta/` must be tracked in git — the migrator needs `_journal.json`
  or the app crash-loops on the server. (The lesson from mva-manager.)
- `VITE_GOOGLE_CLIENT_ID` is a Docker **build arg**, not a runtime env var
  (Vite inlines it at build time); compose passes it from `GOOGLE_CLIENT_ID`.
  Set it at runtime instead and you get a login button that does nothing.
- The checked-in nginx template is **plain HTTP on purpose**. certbot must be
  able to reload nginx to answer the HTTP-01 challenge, and nginx refuses to
  start while `ssl_certificate` points at a cert that does not exist yet — so
  a config with the TLS block written up front deadlocks on a fresh host.
  Let certbot add the 443 block.
- `/mcp` needs its own nginx location with `proxy_buffering off` and a long
  `proxy_read_timeout`: the MCP streamable-HTTP transport holds a GET open as
  an SSE stream, which nginx would otherwise buffer and then time out at 60s.
- The healthcheck uses `node -e` rather than wget/curl — neither is installed
  in `node:22-slim`.
- The `mva-manager_default` network must exist (mva stack running) before
  `docker compose up`; the network is declared external here.
- **mva's .env `POSTGRES_PASSWORD` is stale** (learned deploying blanket): the
  postgres volume was initialized with a different password. The truthful
  source is the running app's env: `docker inspect mva-app | grep DATABASE_URL`.
  In-container `psql` can't catch this — pg_hba trusts local connections, so
  the password isn't checked unless you connect over the network.
