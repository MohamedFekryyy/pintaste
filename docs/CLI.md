# CLI Reference

Every command in `pintaste` (`src/cli.ts`) works against both public Pinterest URLs (zero auth) and optional Pinterest API v5 credentials (`PINTEREST_ACCESS_TOKEN`).

---

## Supported Pinterest Inputs

| Input Format | Parsed Kind | Example |
| --- | --- | --- |
| Profile URL | `profile` | `https://www.pinterest.com/studio/` |
| `@handle` | `profile` | `@studio` |
| Board URL | `board` | `https://www.pinterest.com/studio/web-design/` |
| Section URL | `section` | `https://www.pinterest.com/studio/web-design/typography/` |
| Regional domain | `profile` / `board` / `section` | `https://fr.pinterest.co.uk/studio/editorial/` |
| Short link | Resolved via HTTP redirect | `https://pin.it/abc123` |
| API v5 Board ID | `v5-board` (requires token) | `v5:board:578783058300266316` or numeric ID (`>= 6` digits) |

---

## Commands

### `pintaste setup [url]`
1-step onboarding wizard:
1. Syncs `[url]` if provided (automatically binds boards to `.pintaste.json` when run inside a project directory, or saves profiles globally).
2. Installs `SKILL.md` + `extract-taste` helpers (`--global` by default, or `--project`).
3. Auto-configures detected MCP clients (Claude Desktop, Cursor, Windsurf, Antigravity) when confirmed or when `--configure-mcp` / `--yes` is passed, and prints the Claude Code `claude mcp add` one-liner. When run from npm, clients are set to launch `npx -y pintaste@latest mcp`, so they update on restart; a source checkout points them at its own build.

```bash
pintaste setup https://www.pinterest.com/studio/web-design/
pintaste setup https://www.pinterest.com/studio/ --yes --configure-mcp --global
```

### `pintaste <url-or-@handle>` (URL Shorthand)
Paste any Pinterest URL or `@handle` directly without a subcommand:
- **Profile / `@handle`:** runs `sync` globally to set your baseline profile taste.
- **Board / Section inside a project repo** (contains `.git`, `package.json`, or `.pintaste.json`): runs `link` (syncs into `taste/<slug>/` and binds `.pintaste.json`).
- **Board / Section outside a project repo:** runs `sync` globally into `~/.pintaste/taste/<slug>/`.

### `pintaste sync <url-or-@handle> [options]`
Fetches pins, stitches `source.jpg` + `.pins/`, measures the palette, recurring accents, gradients and per-pin materials into a form profile (`digest.json`), and scaffolds a starter canvas in `taste/<slug>/index.html` whose primitives, fonts and scene follow that profile.
- Use `--link` to also bind to `.pintaste.json`.
- Use `--out <dir>` to write `<dir>/<slug>/` directly.
- Re-syncing preserves an already-refined `index.html` unless `--force` is passed.
- When the sync creates a new board, it opens the board page in the default browser as soon as the pins are known: the page follows the sync and becomes the board when it is ready. Re-syncs of an existing collection do not open anything; an open board shows "Updating from Pinterest". Pass `--open` to open every time or `--no-open` to never open, or set `PINTASTE_OPEN=auto|always|never`. The same applies to `link` and `setup`. Nothing opens in CI, over SSH, or on Linux without a display. `--json` output reports `canvasCreated` and `canvasOpen: { opened, reason, url }`.

### `pintaste link <url-or-slug> [--dir <repo>] [--limit 16]`
Binds an existing synced collection slug or new Pinterest URL to `<repo>/.pintaste.json`.

### `pintaste list [--dir <repo>] [--json]`
Lists project-bound collections, local `taste/` folders, globally synced collections, and the active `profileSlug`.

### `pintaste inspect [slug-or-url] [--refresh auto|force|cache] [--dir <repo>] [--json]`
Checks freshness according to `--refresh` (default `auto`), prints live delta notifications if new pins were pulled, and outputs `Status`, `Feels`, `Rules`, `Avoid`, `Palette`, and `Pieces`.
- If `[slug-or-url]` is omitted, automatically resolves the active project collection or global profile.
- Passing a Pinterest URL directly syncs it on the fly if not cached yet.

### `pintaste open [slug] [--port 4317] [--no-open] [--dir <repo>] [--json]`
Opens the board: the one board page, with comments and a live status line. The shared board server serves it on `http://127.0.0.1:4317/<slug>-<id>/`; `open` starts that server when it is not running, and it stops by itself about 30 minutes after the last board tab closes. The status line says what is happening as it happens: Draft, Updating from Pinterest, Your agent is refining this board, Applying 2 comments, comments waiting, or Refined · v3. Comments are saved to `taste/<slug>/comments.json`; ask your agent to "apply my pintaste board comments" (MCP prompt `apply-board-comments`) and it updates `index.html` and `digest.json` together, and the page reloads with each applied comment, its diff and the new version. **Undo** in the panel restores the board and digest from before the latest applied batch. Defaults to the active project/profile collection.
- The server answers only `127.0.0.1` / `localhost` hosts, refuses cross-origin writes, and never serves dotfiles (`.pins/`, `.history/`, `.activity.json`).
- `--port` is the port to try first when the server has to start. `--no-open` prints the URL without opening a browser. `--json` prints `{ slug, url, canvasPath, commentsPath, opened }`.
- With `PINTASTE_BOARD_SERVER=off`, opens `taste/<slug>/index.html` as a plain file (no comments or status).

### `pintaste review [slug]`
The same as `pintaste open`; kept for scripts and habits from 0.6.

### `pintaste comments [slug] [--dir <repo>] [--json]`
Lists the comments left on a board with their status (`open`, `working`, `applied`, `declined`, `reverted`), the agent's reply, and the current board version. `--json` prints the whole `comments.json` state.

### `pintaste export [slug] [--format css|tailwind|tokens] [--out <file>] [--refresh auto|force|cache] [--dir <repo>]`
Exports the collection's synthesized `:root` tokens, Google Fonts, typography scale, geometry, and guardrails as:
- `css`: `:root` custom properties, `@import` Google Fonts, and `.taste-surface` / `.taste-card` / `.taste-heading` helpers
- `tailwind`: Tailwind v4 `@theme { ... }` block
- `tokens`: W3C Design Tokens JSON (`$type`, `$value`)

### `pintaste refine [slug] [--provider auto|gemini|anthropic|openai] [--force] [--dir <repo>] [--json]`
Deep-refines `taste/<slug>/index.html` from `source.jpg` + `digest.json` using `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, or `OPENAI_API_KEY` (removing `Status: starter`). Already-refined canvases are protected unless `--force` is passed. If no API key is set, prints a ready-to-paste multimodal prompt for any coding agent.

### `pintaste watch [slug-or-url] [--interval 60] [--dir <repo>]`
Polls Pinterest every `--interval` seconds (minimum `5s`, default `60s`), logs when new pins are detected, rebuilds `source.jpg` + `digest.json`, and preserves refined `index.html` canvases with a drift note.

### `pintaste measure <site|image|crop|pick|check> ...`
Pass-through wrapper to bundled `assets/extract-taste/measure.mjs`:
```bash
pintaste measure image taste/interior/.pins/01-*.jpg /tmp/m
pintaste measure crop taste/interior/.pins/01-*.jpg 100,100,320,240 /tmp/crop.png
pintaste measure pick taste/interior/.pins/01-*.jpg 40,40 120,80
```

### `pintaste check [slug-or-path] [--tmp <dir>]`
Validates a canvas `index.html` (by slug or file path; defaults to active project/profile) against `extract-taste` structural, contrast, focus, and `prefers-reduced-motion` rules.

### `pintaste install-skill [--project | --global] [--agents-md] [--dir <repo>]`
Installs `SKILL.md` + `extract-taste` runtime files into:
- `--project` (default): `<repo>/.agents/skills/pintaste/`
- `--global`: `~/.agents/skills/pintaste/`
- `--agents-md`: creates or appends a 2-line `## Design Taste` pointer to `<repo>/AGENTS.md`.

### `pintaste auth [--port 3000]`
If `PINTEREST_APP_ID` and `PINTEREST_APP_SECRET` are set, launches the local `/auth` browser OAuth helper; otherwise prints instructions for generating a Pinterest API v5 token.

### `pintaste mcp [--http] [--port 3000] [--dir <repo>]`
Starts the Taste MCP server over `stdio` (default) or stateless Streamable HTTP (`--http`). In `stdio` mode it also subscribes to the local board server's SSE stream to push new board comments directly into channel-capable clients (such as Claude Code with `--dangerously-load-development-channels server:pintaste`; controlled by `PINTASTE_CHANNEL=auto|on|off`). The HTTP server accepts connections from this machine only; set `PINTASTE_HOST=0.0.0.0` (with `REQUIRE_AUTH=1`) to accept other machines.

### `pintaste --version` / `pintaste -v`
Prints the installed version, read from the package's `package.json`.

---

## Global Flags Reference

| Flag | Applies To | Description |
| --- | --- | --- |
| `--slug <name>` | `sync`, `link` | Override target folder slug (sanitized to `[a-z0-9-]`, max 80 chars) |
| `--limit <n>` | `sync`, `link` | Max pins sampled into `source.jpg` (`1–25`, default `16`) |
| `--out <dir>` | `sync` | Custom output parent directory |
| `--dir <repo>` | Most commands | Target project directory (defaults to `process.cwd()`) |
| `--refresh <mode>` | `inspect`, `export` | `auto` (TTL check, default), `force` (always fetch), `cache` (offline) |
| `--format <fmt>` | `export` | `css` (default), `tailwind`, or `tokens` (W3C JSON) |
| `--provider <ai>` | `refine` | `auto` (default), `gemini`, `anthropic`, or `openai` |
| `--interval <sec>` | `watch` | Polling interval in seconds (default `60`) |
| `--force` | `sync`, `link`, `refine` | Overwrite an existing refined `index.html` |
| `--open` / `--no-open` | `sync`, `link`, `setup`, `open`, `review`, URL shorthand | Always / never open the canvas in the browser afterwards (default: only a newly created canvas; overrides `PINTASTE_OPEN`) |
| `--v5` | `sync`, `link` | Prefer Pinterest API v5 over public scraping |
| `--project` / `--global` | `setup`, `install-skill` | Scope for installing `SKILL.md` |
| `--configure-mcp` / `--no-configure-mcp` | `setup` | Enable or opt out of merging `pintaste` into detected MCP client configs |
| `--yes` | `setup` | Run non-interactively using defaults/flags |
| `--agents-md` | `install-skill` | Add taste instructions to `AGENTS.md` |
| `--http` / `--port <n>` | `mcp`, `auth` | Run Streamable HTTP server on port `<n>` (default `3000`) |
| `--port <n>` | `open`, `review` | Port to try first when the board server starts (default `4317`) |
| `--tmp <dir>` | `check` | Custom temp directory for `measure.mjs check` screenshots |
| `--json` | `setup`, `sync`, `link`, `list`, `inspect`, `install-skill`, `review`, `comments` | Emit machine-readable JSON |
