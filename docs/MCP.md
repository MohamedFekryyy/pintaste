# Pinterest MCP Server Guide

`pintaste-mcp` (`src/mcp/server.ts`) is a thin, taste-first Pinterest MCP (Model Context Protocol) server exposing **9 focused tools**, **3 live resources**, and **2 prompts** over `stdio` or stateless Streamable HTTP.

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

### Option 2: Claude Code CLI
```bash
claude mcp add pintaste -- node "/absolute/path/to/dist/mcp/stdio.js"
```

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

## Tools Reference (9 Tools)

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
Returns parsed `index.html` (`status`, `feels`, `rules`, `swaps`, `avoid`, `:root` tokens, `pieces`), `digest.json`, and `liveStatus`.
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

---

## Opening the canvas

A sync that creates `taste/<slug>/index.html` for the first time opens it in the user's default browser, so they see the canvas without asking. Every agent gets the same result fields and decides what to do from them:

| Where the server runs | What happens | `canvasOpen` |
| --- | --- | --- |
| Local `stdio` client on a desktop (Claude Code, Claude Desktop, Cursor, Windsurf, Antigravity) | Opens in the default browser | `{ "opened": true, ... }`: tell the user it is open; do not open it again |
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

The server declares `resources.subscribe: true` and handles `resources/subscribe` and `resources/unsubscribe`. When `PINTASTE_POLL_SECONDS > 0` in `stdio` mode (`src/mcp/stdio.ts`), background updates automatically send:
- `notifications/resources/updated` for subscribed `taste://collection/<slug>/digest` and `taste://collection/<slug>/canvas` URIs
- `notifications/resources/list_changed`

---

## Prompts

- **`extract-board-taste`** (`args: { slug }`): Instructs the agent to call `taste_get_moodboard` + `taste_get_collection`, refine `taste/<slug>/index.html` with `extract-taste` pieces, and validate with `taste_check_canvas`.
- **`apply-project-taste`** (`args: { task }`): Instructs the agent to load the active project/profile taste via `taste_get_collection` + `taste_get_moodboard`, inspect `liveStatus`, and build `task` strictly from those `:root` tokens and rules.
