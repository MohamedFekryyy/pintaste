# Pinterest MCP Server Guide

`pintaste-mcp` (`src/mcp/server.ts`) is a thin, taste-first Pinterest MCP (Model Context Protocol) server exposing **13 focused tools**, **4 live resources**, and **3 prompts** over `stdio` or stateless Streamable HTTP.

---

## Client Configuration

### Option 1: Automatic Setup
```bash
pintaste setup --configure-mcp --yes
```
Safely merges `mcpServers.pintaste` into any detected client config without modifying existing servers (`src/setup/mcp-clients.ts`):
- **Claude Desktop** (`~/Library/Application Support/Claude/claude_desktop_config.json` on macOS)
- **Cursor** (`~/.cursor/mcp.json`)
- **Windsurf** (`~/.codeium/windsurf/mcp_config.json`)
- **Antigravity** (`~/.gemini/antigravity/mcp_config.json`)

When pintaste runs from npm (`npx` or a global install), setup writes `"command": "npx", "args": ["-y", "pintaste@latest", "mcp"]`, so each client restart runs the newest release. A source checkout writes `"command": "node"` with the absolute path to its own `dist/mcp/stdio.js`. Running setup again moves older entries that pointed at one downloaded copy over to `pintaste@latest`, keeps their `env` and other fields, and leaves an entry pinned to a specific version (for example `pintaste@0.5.0`) alone.

**Updating:** clients set up this way update on restart. If yours was configured before 0.6.1, run `npx pintaste@latest setup --configure-mcp --yes` once, then restart the client.

### Option 2: Claude Code CLI
```bash
claude mcp add pintaste -- npx -y pintaste@latest mcp
```
From a source checkout, use `claude mcp add pintaste -- node "/absolute/path/to/dist/mcp/stdio.js"` instead.

### Option 3: Manual `stdio` JSON (with Live Background Polling)
```json
{
  "mcpServers": {
    "pintaste": {
      "command": "pintaste-mcp",
      "env": {
        "PINTASTE_TTL_SECONDS": "60",
        "PINTASTE_POLL_SECONDS": "60"
      }
    }
  }
}
```
*(If `pintaste-mcp` is not on your GUI app's `PATH`, use `"command": "node"` with `"args": ["/absolute/path/to/dist/mcp/stdio.js"]`.)*

### Option 4: `npx` (No Install)
```json
{
  "mcpServers": {
    "pintaste": {
      "command": "npx",
      "args": ["-y", "pintaste", "mcp"]
    }
  }
}
```
This is the launch command published in the repo-root `server.json` for the [MCP Registry](https://registry.modelcontextprotocol.io), where the server is named `io.github.MohamedFekryyy/pintaste` (matching `mcpName` in `package.json`).

### Option 5: Remote Streamable HTTP
```bash
npm run start:http
# Health: GET  http://localhost:3000/health
# MCP:    POST http://localhost:3000/mcp
```

---

## Tools Reference (13 Tools)

### 1. `taste_sync_source`
Fetches a Pinterest profile, board, section, or `v5:board:<id>`, builds `source.jpg` + `digest.json` + starter `index.html`.
- **Inputs:**
  - `source` (`string`, required): Pinterest URL, `@username`, or `v5:board:<id>`
  - `slug` (`string?`): Custom slug
  - `limit` (`number?`, `1–25`): Sampled pin count (default `16`)
  - `project_dir` (`string?`): Project directory to write `taste/<slug>/` into
  - `bind_project` (`boolean?`): Bind into `.pintaste.json`
  - `force` (`boolean?`): Overwrite an existing refined `index.html`
- **Opens new canvases:** when the sync creates `index.html` for the first time, a local `stdio` server opens it in the user's default browser. The result carries `canvasCreated` and `canvasOpen: { opened, reason }` so the agent knows whether to mention it or show `canvasPath` itself. The same happens for first syncs triggered by `taste_bind_project`, or by passing an unsynced URL to `taste_get_collection` / `taste_get_moodboard`. See [Opening the canvas](#opening-the-canvas).

### 2. `taste_list_collections`
Lists project-bound collections, local/global synced collections, active `profileSlug`, and optionally remote API v5 boards (including secret boards).
- **Inputs:** `project_dir` (`string?`), `include_remote_v5` (`boolean?`)
- **Annotations:** `readOnlyHint: true`

### 3. `taste_get_collection`
Returns parsed `index.html` (`status`, `feels`, `rules`, `swaps`, `avoid`, `:root` tokens, `pieces`), `digest.json`, `liveStatus`, and `comments` (`{ open, working, applied, revision }`, see [Comment mode](#comment-mode)).
- **Inputs:**
  - `slug` (`string?`): Collection slug, **or** Pinterest URL/`@handle` (auto-syncs on the fly), **or omit** to resolve the active project/profile collection
  - `project_dir` (`string?`)
  - `refresh` (`"auto" | "force" | "cache"`, default `"auto"`)
  - `include_pins` (`boolean?`, default `true`)
- **Annotations:** `readOnlyHint: false`, `openWorldHint: true`

### 4. `taste_get_moodboard`
Returns the stitched visual contact sheet (`source.jpg`) as an MCP `ImageContent` block (`mimeType: "image/jpeg"`) alongside a JSON text block containing `liveStatus`, `palette`, `feels`, `rules`, and indexed pins (`01`..`25`).
- **Inputs:**
  - `slug` (`string?`): Slug, Pinterest URL/`@handle`, or omit for active project/profile
  - `project_dir` (`string?`)
  - `refresh` (`"auto" | "force" | "cache"`, default `"auto"`)
- **Annotations:** `readOnlyHint: false`, `openWorldHint: true`

### 5. `taste_get_profile`
Returns the designer's global profile-level taste (`profileSlug`, `liveStatus`, `canvas`, `digest`, and `collections`), checking Pinterest for updates per `refresh`.
- **Inputs:** `project_dir` (`string?`), `refresh` (`"auto" | "force" | "cache"`, default `"auto"`)
- **Annotations:** `readOnlyHint: false`, `openWorldHint: true`

### 6. `taste_search_pins`
Searches synced collections by title, description, domain, or dominant color hex. Refreshes `slug` live when `slug` is provided.
- **Inputs:** `query` (`string?`), `slug` (`string?`), `limit` (`number?`, `1–50`, default `15`), `project_dir` (`string?`), `refresh` (`"auto" | "force" | "cache"`)
- **Annotations:** `readOnlyHint: false`, `openWorldHint: true`

### 7. `taste_bind_project`
Binds an existing collection slug or new Pinterest URL to `project_dir/.pintaste.json`.
- **Inputs:** `source_or_slug` (`string`, required), `project_dir` (`string?`), `limit` (`number?`, `1–25`)

### 8. `taste_check_canvas`
Runs bundled `assets/extract-taste/measure.mjs check` against a collection's `index.html`, saves solo renders in `taste/<slug>/.check/`, and returns structured pass/fail output (`screenshotsDir`, `output`).
- **Inputs:** `slug` (`string?`, omits to active project/profile), `project_dir` (`string?`)
- **Annotations:** `readOnlyHint: true`

### 9. `taste_export_tokens`
Exports a collection's synthesized & canvas tokens as drop-in CSS custom properties (`css`), Tailwind v4 (`tailwind`), or W3C Design Tokens JSON (`tokens`).
- **Inputs:** `slug` (`string?`, slug or Pinterest URL; omit for active project/profile), `format` (`"css" | "tailwind" | "tokens"`), `project_dir` (`string?`), `refresh` (`"auto" | "force" | "cache"`)
- **Annotations:** `readOnlyHint: false`, `openWorldHint: true`

### 10. `taste_get_comments`
Returns the comments people left on a collection's board (`taste/<slug>/comments.json`). By default it claims the open ones: they show as *working* on the board, and `index.html` + `digest.json` are snapshotted into `taste/<slug>/.history/` so the person can undo the change.
- **Inputs:** `slug` (`string?`, omit for active project/profile), `project_dir` (`string?`), `claim` (`boolean?`, default `true`; `false` only reads), `include_resolved` (`boolean?`, default `false`)
- **Returns:** `comments` (each with `id`, `piece`, `pieceName`, `text`, `status`), `revision`, `tasteDir`, `canvasPath`, `digestPath`

### 11. `taste_update_tokens`
Changes `--taste-*` tokens and design-system lines in one step: rewrites the token in the canvas `:root` and in `digest.json` `designSystem.tokens`, and adds or removes `designSystem.rules` / `designSystem.avoid` lines. Edits are recorded as overrides in `comments.json`, so a later Pinterest sync that rebuilds the digest keeps them. Returns the before/after of each change.
- **Inputs:** `slug` (`string?`), `project_dir` (`string?`), `tokens` (`Record<string, string>?`, names must start with `--taste-`, values must be plain CSS values), `rules` (`{ add?, remove? }`), `avoid` (`{ add?, remove? }`)
- **Annotations:** `idempotentHint: true`

### 12. `taste_resolve_comments`
Closes the comments the agent worked on. `applied` comments are saved as the next board version (`revision`) with the changes recorded by `taste_update_tokens` plus any extra `changes` (for example piece edits made directly in `index.html`). `declined` comments keep the version and show the reply.
- **Inputs:** `slug` (`string?`), `project_dir` (`string?`), `ids` (`string[]?`, default: every comment being worked on), `reply` (`string`, one plain line), `outcome` (`"applied" | "declined"`, default `"applied"`), `changes` (`{ kind, name?, before?, after?, text? }[]?`)

### 13. `taste_open_review`
Opens a board in the default browser (unless `PINTASTE_OPEN=never`): the one board page, served on `127.0.0.1` by the shared board server, with comments and the live status line. Only on a local `stdio` server; the Streamable HTTP server tells the agent to ask the user to run `npx pintaste open`.
- **Inputs:** `slug` (`string?`), `project_dir` (`string?`), `open` (`boolean?`, default `true`)
- **Returns:** `url`, `opened`, `comments`

---

## Comment mode

People comment on the board itself, and their agent applies each comment to the board and to `digest.json` together.

1. The person opens the board (`npx pintaste open`, or the agent calls `taste_open_review`). It is served on `http://127.0.0.1:4317/<slug>-<id>/` with a comment button on every piece and a comments panel. Comments are written to `taste/<slug>/comments.json`.
2. **Direct push (Claude Code Channels):** In `stdio` mode, `pintaste` declares `capabilities.experimental["claude/channel"]` and subscribes to the local board server's SSE stream (`/__pintaste/api/events`, authenticated with the `0600` token in `board-server.json`). When Claude Code is launched with channels enabled:
   ```bash
   claude --dangerously-load-development-channels server:pintaste
   ```
   every new comment is pushed straight into your running session via `notifications/claude/channel` (`<channel source="pintaste">`), waking the agent automatically without copy-paste. Set `PINTASTE_CHANNEL=off` to disable channel push, or `PINTASTE_CHANNEL=on` to force it for custom channel-capable clients (default: `auto`). Served board pages enforce a strict CSP (`script-src 'self'`) and load `canvas.js` from Pintaste's own bundle so cloned boards cannot run scripts to forge comments.
3. **Other MCP clients (Cursor, Antigravity, Windsurf, Claude Desktop):** Standard MCP does not let a server wake an idle chat, so the board offers the copyable `"Apply my pintaste board comments"` prompt. In addition, `taste_get_collection`, `taste_get_moodboard`, and `taste_get_profile` surface waiting comments (`comments.open` + `pendingCommentsNote`), and clients subscribed to `taste://collection/{slug}/comments` receive `notifications/resources/updated`.
4. The agent runs the `apply-board-comments` flow: `taste_get_comments` → `taste_update_tokens` for tokens and rules → direct `<template>` edits in `index.html` for piece craft → `taste_check_canvas` → `taste_resolve_comments`.
5. The board polls every 1.5 s, says "Applying 2 comments" while the agent works, reloads when `index.html` changes, shows each applied comment with its diff and the new version, and offers one-click **Undo** of the latest applied batch.

Every comment applies to the whole system: agents are told to change the tokens and rules behind what the person pointed at, not one swatch in isolation. Comments that edit tokens protect a starter canvas from being regenerated by a live sync, the same way a refined canvas is.

| Status | Meaning |
| --- | --- |
| `open` | Waiting for the agent; the person can still remove it |
| `working` | Claimed by `taste_get_comments`; the board is snapshotted |
| `applied` | Saved as board version `revision`, with `reply` and `changes` |
| `declined` | The agent replied without changing the board |
| `reverted` | Undone from the board |

---

## Opening the board

Every board has one page: the board on the local board server, with comments and a status line that says what is happening as it happens. One background process serves every board on `127.0.0.1:4317` (or a free port); whoever opens a board first starts it, and it stops by itself about 30 minutes after the last board tab closes. `PINTASTE_BOARD_SERVER=off` opens the plain `index.html` instead.

| Status line | When |
| --- | --- |
| Reading page with steps (found pins, collecting, measuring, writing) | First sync, before the board exists; it becomes the board when ready |
| Updating from Pinterest | A re-sync or live refresh is rebuilding the board |
| Your agent is refining this board | An agent called `taste_get_moodboard` on a starter board (or `pintaste refine` is running); clears when the new `index.html` lands, or after 30 minutes |
| Applying 2 comments | An agent claimed comments with `taste_get_comments` |
| 2 comments waiting · tell your agent to apply them | Comments nobody has picked up yet |
| Draft · first read of 13 pins · ask your agent to refine it | A starter board |
| Updated from Pinterest · 2 new pins | Shown for a few seconds after an update that added pins |
| Refined · v3 | A refined board at comment version 3 |

Syncs and tools record this in `taste/<slug>/.activity.json` (gitignored, never served).

A sync that creates a board opens it in the user's default browser as soon as the pins are known, so they watch it being read. Every agent gets the same result fields and decides what to do from them:

| Where the server runs | What happens | `canvasOpen` |
| --- | --- | --- |
| Local `stdio` client on a desktop (Claude Code, Claude Desktop, Cursor, Windsurf, Antigravity) | Opens in the default browser | `{ "opened": true, "url": ... }`: tell the user it is open (give the `url`); do not open it again |
| Streamable HTTP (remote or hosted) | Nothing opens; the server cannot reach the user's desktop | `{ "opened": false, "reason": "remote HTTP server ..." }`: show `canvasPath` with the agent's own preview or browser tool, or give the user the path |
| CI, SSH, or Linux without a display | Nothing opens | `{ "opened": false, "reason": ... }` |
| Collection already existed (re-sync, live refresh) | Nothing opens | `{ "opened": false, "reason": "canvas already existed" }` |

Set `PINTASTE_OPEN` in the client's `env` block to change this: `auto` (default), `always` (open on every sync), or `never`.

---

## Resources & Live Notifications

| Resource URI | MIME Type | Behavior |
| --- | --- | --- |
| `taste://collections` | `application/json` | Index of project bindings, profile slug, and all synced collections |
| `taste://collection/{slug}/canvas` | `text/html` | Live-refreshed `index.html` canvas for `{slug}` |
| `taste://collection/{slug}/digest` | `application/json` | Live-refreshed `digest.json` for `{slug}` |
| `taste://collection/{slug}/comments` | `application/json` | Board comments, replies, and revision (`comments.json`) for `{slug}` |

The server declares `resources.subscribe: true` and handles `resources/subscribe` and `resources/unsubscribe`. In `stdio` mode (`pintaste mcp` and `pintaste-mcp`):
- New comments on the local board server emit `notifications/resources/updated` for subscribed `taste://collection/<slug>/comments` URIs (and `notifications/claude/channel` for channel-capable clients when `PINTASTE_CHANNEL` is not `off`).
- When `PINTASTE_POLL_SECONDS > 0`, background Pinterest updates automatically send `notifications/resources/updated` for subscribed `taste://collection/<slug>/digest` and `taste://collection/<slug>/canvas` URIs plus `notifications/resources/list_changed`.

---

## Prompts

- **`extract-board-taste`** (`args: { slug }`): Instructs the agent to call `taste_get_moodboard` + `taste_get_collection`, refine `taste/<slug>/index.html` with `extract-taste` pieces, and validate with `taste_check_canvas`.
- **`apply-board-comments`** (`args: { slug? }`): Walks the agent through applying the comments left on the board: `taste_get_comments`, `taste_update_tokens` (board and `digest.json` together), piece edits, `taste_check_canvas`, and `taste_resolve_comments` with a one-line reply.
- **`apply-project-taste`** (`args: { task }`): Instructs the agent to load the active project/profile taste via `taste_get_collection` + `taste_get_moodboard`, inspect `liveStatus`, and build `task` strictly from those `:root` tokens and rules.
