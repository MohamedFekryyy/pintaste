# OAuth 2.1, Secret Boards & Hosting Guide

`pintaste` uses a **two-tier** Pinterest strategy so designers never hit an OAuth wall for public inspiration, while still supporting private/secret boards via the official Pinterest API v5.

---

## Tier 1 (Public) vs. Tier 2 (Pinterest API v5)

| Capability | Tier 1: Public HTML + RSS | Tier 2: Official Pinterest API v5 |
| --- | --- | --- |
| Auth required? | **None** | `PINTEREST_ACCESS_TOKEN` or OAuth 2.1 |
| Public profiles, boards & sections | Yes | Yes (own account under Trial; multi-user under Standard) |
| Secret / private boards | No | **Yes** (`boards:read_secret`, `pins:read_secret`) |
| Numeric `v5:board:<id>` lookup | No | **Yes** |
| Pinterest Developer App needed? | No | Yes (`developers.pinterest.com/apps/`) |

> **Pinterest API v5 Note:** New Pinterest apps start in **Trial access**, which authorizes your own Pinterest account. Letting other designers connect to a hosted deployment requires Pinterest's **Standard access** approval.

---

## Connecting Pinterest API v5

### Option A: Quickest Local Token (Dashboard)
1. Create an app at [developers.pinterest.com/apps](https://developers.pinterest.com/apps/).
2. Generate a token under **Manage → Configure → Generate Access Token** (Production).
3. Export it in your environment or `.env`:
   ```bash
   export PINTEREST_ACCESS_TOKEN="pina_..."
   ```

### Option B: Local Browser OAuth (`/auth`)
1. Register `http://localhost:3000/auth/callback` as a redirect URI on your Pinterest app.
2. Set `PINTEREST_APP_ID` and `PINTEREST_APP_SECRET`, then run:
   ```bash
   pintaste auth
   # Opens http://localhost:3000/auth -> prints export PINTEREST_ACCESS_TOKEN="..."
   ```

### Option C: Hosted Streamable HTTP MCP with Stateless OAuth 2.1
```bash
PINTEREST_APP_ID=... \
PINTEREST_APP_SECRET=... \
PUBLIC_BASE_URL=https://pintaste.example.com \
MCP_AUTH_SECRET="$(openssl rand -hex 32)" \
REQUIRE_AUTH=1 \
PINTASTE_HOST=0.0.0.0 \
npm run start:http
```
- The server listens on `127.0.0.1` unless `PINTASTE_HOST` is set, so a container or a proxy on another machine needs `PINTASTE_HOST=0.0.0.0`. Leave it out when the proxy runs on the same machine.
- Request bodies over 1 MB get `413`.
- `GET /health` reports server status, `public_mode_enabled`, `oauth_enabled`, and whether `MCP_AUTH_SECRET` is ephemeral.
- `GET /.well-known/oauth-protected-resource` (RFC 9728) and `GET /.well-known/oauth-authorization-server` (RFC 8414) advertise OAuth 2.1 discovery.
- `POST /register` (RFC 7591), `GET /authorize` (PKCE `S256`), and `POST /token` seal each caller's Pinterest token inside an AES-256-GCM bearer token (`src/auth/tokens.ts`) with zero server-side storage.
- Default read-only scopes requested: `user_accounts:read,boards:read,boards:read_secret,pins:read,pins:read_secret`.
- Comment mode stays on the user's machine. The hosted server still offers `taste_get_comments`, `taste_update_tokens` and `taste_resolve_comments` for collections it can read, but `taste_open_review` refuses to start a review page and tells the agent to ask the user to run `npx pintaste open` locally. The board server itself binds to `127.0.0.1` only and is never exposed by the HTTP server.

---

## Complete Environment Variables Reference

Matches `src/config.ts` and `.env.example`:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PINTASTE_HOME` | `~/.pintaste` | Global taste registry & synced profile/board cache directory |
| `PINTASTE_TTL_SECONDS` | `60` | Freshness TTL before `refresh: "auto"` checks Pinterest (`0` = always live) |
| `PINTASTE_POLL_SECONDS` | `0` | Background polling interval in `stdio` MCP mode (`> 0` emits `resources/updated`) |
| `PINTASTE_OPEN` | `auto` | Open a board in the default browser after a sync: `auto` (only a newly created board), `always`, or `never`. A Streamable HTTP server never opens in `auto` |
| `PINTASTE_BOARD_SERVER` | `on` | `off` never starts the local board server: boards open as plain files, without comments or live status |
| `PINTEREST_ACCESS_TOKEN` | — | Optional Pinterest API v5 bearer token for secret boards / `v5:board:<id>` |
| `PINTEREST_APP_ID` | — | Pinterest app ID for `/auth` and OAuth 2.1 proxy |
| `PINTEREST_APP_SECRET` | — | Pinterest app secret for OAuth token exchange |
| `PINTEREST_REDIRECT_URI` | `http://localhost:3000/auth/callback` | Redirect URI for local `/auth` browser flow |
| `PINTEREST_SANDBOX` | `0` | Set `1` or `true` to target `https://api-sandbox.pinterest.com/v5` |
| `PINTEREST_API_BASE_URL` | `https://api.pinterest.com/v5` | Explicit API v5 root override |
| `PINTEREST_MAX_RETRIES` | `3` | Retry attempts (`1–10`) for `429` / `5xx` responses |
| `PORT` | `3000` | Port for `pintaste mcp --http` / `pintaste auth` |
| `PINTASTE_HOST` | `127.0.0.1` | Address the HTTP server listens on. The default accepts this machine only; `0.0.0.0` accepts other machines, so set `REQUIRE_AUTH=1` with it |
| `PUBLIC_BASE_URL` | Derived from request | Public HTTPS origin behind a reverse proxy for OAuth metadata |
| `MCP_AUTH_SECRET` | Random per boot | Secret key for sealing OAuth 2.1 tokens across restarts |
| `REQUIRE_AUTH` | `0` | Set `1` or `true` to require bearer auth on `POST /mcp` (disables anonymous public mode) |
| `GEMINI_API_KEY` | — | Optional Gemini Vision key for `pintaste refine` |
| `ANTHROPIC_API_KEY` | — | Optional Anthropic Claude Vision key for `pintaste refine` |
| `OPENAI_API_KEY` | — | Optional OpenAI Vision key for `pintaste refine` |
