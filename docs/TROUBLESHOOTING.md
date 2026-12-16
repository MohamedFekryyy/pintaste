# Troubleshooting

### `npm i -g pintaste` fails in `sharp` with "Please add node-addon-api to your dependencies"
Pintaste 0.6.1 and earlier depended on `sharp@0.34`, whose install script builds from source whenever it finds a globally installed libvips through `pkg-config`, for example after `brew install vips` (or as a dependency of another Homebrew formula). Without a compiler toolchain and `node-addon-api` the build fails and the whole install stops. Pintaste 0.6.2 depends on `sharp@0.35`, which has no install script and always uses its prebuilt binary and bundled libvips, so a Homebrew libvips no longer matters. Upgrade:
```bash
npm i -g pintaste@latest
```
If you have to install 0.6.1 or earlier, tell sharp to ignore the global libvips:
```bash
SHARP_IGNORE_GLOBAL_LIBVIPS=1 npm i -g pintaste@0.6.1
```
Do not add `node-addon-api` to work around it: that builds sharp against your Homebrew libvips, which then breaks when Homebrew upgrades it.

---

### `pintaste: permission denied` right after a global install
The 0.6.1 package shipped `dist/cli.js` and `dist/mcp/stdio.js` without the execute bit. 0.6.2 marks every `bin` file executable when it builds (`scripts/make-bin-executable.mjs`). Upgrade with `npm i -g pintaste@latest`, or on 0.6.1 run:
```bash
chmod +x "$(npm root -g)/pintaste/dist/cli.js" "$(npm root -g)/pintaste/dist/mcp/stdio.js"
```
Check what you have installed with `pintaste --version`.

---

### `zsh: command not found: pintaste` after `npm link`
Homebrew Node installs global symlinks into `/opt/homebrew/Cellar/node/<version>/bin`, which may not be in your shell `PATH`. Symlink `pintaste` and `pintaste-mcp` into `~/.local/bin` (or any directory in your `PATH`):
```bash
mkdir -p ~/.local/bin
ln -sf "/path/to/pintaste/dist/cli.js" ~/.local/bin/pintaste
ln -sf "/path/to/pintaste/dist/mcp/stdio.js" ~/.local/bin/pintaste-mcp
which pintaste
```

---

### Synced board shows `0 pins` (`pinSignature: "empty"`)
A newly created public board with 0 pins scaffolds a valid waiting `index.html` and `digest.json` without `source.jpg`. As soon as you pin your first reference to that board on Pinterest:
- Running `pintaste inspect`, `pintaste watch`, or any MCP read past `PINTASTE_TTL_SECONDS` will automatically detect the new pins, download them, stitch `source.jpg`, and extract the palette.

---

### `Could not fetch public Pinterest data` (`403` or `404`)
- Verify the board is **Public** (not Secret) and the URL resolves in an incognito browser.
- For **Secret / Private boards**, configure Pinterest API v5 (`PINTEREST_ACCESS_TOKEN` or `pintaste auth`) and sync with `--v5` or `v5:board:<id>`.

---

### Newly added pins don't appear immediately in MCP
- By default, `PINTASTE_TTL_SECONDS` is `60`. Wait 60s or pass `refresh: "force"` to `taste_get_moodboard` / `taste_get_collection`, or set `PINTASTE_TTL_SECONDS=0` in your MCP client `env` to check Pinterest on every call.
- If you want background push notifications in `stdio` MCP clients, set `PINTASTE_POLL_SECONDS=60` (or run `pintaste watch` in a terminal).

---

### A browser tab opens after syncing, or does not open when expected
- A sync that creates a new board opens it in the default browser as soon as the pins are known: the page follows the sync step by step and becomes the board when it is ready. Re-syncing an existing collection does not open anything; an open board says "Updating from Pinterest" instead.
- To turn it off, pass `--no-open` on the CLI or set `PINTASTE_OPEN=never` (in your shell, or in the MCP client's `env` block). `PINTASTE_OPEN=always` or `--open` opens on every sync.
- Nothing opens in CI, over SSH, on Linux without `DISPLAY` / `WAYLAND_DISPLAY`, or from the Streamable HTTP server, because none of those can reach your desktop. The tool result still returns `canvasPath`; run `pintaste open [slug]` or let your agent show it.

---

### There is a `pintaste` process running in the background
That is the board server: one process on `127.0.0.1:4317` (or a free port) that serves every board with comments and its live status line. `pintaste open`, a sync, or an agent starts it when a board opens, and it stops by itself about 30 minutes after the last board tab closes. Its port is recorded in `~/.pintaste/board-server.json`. To never start it, set `PINTASTE_BOARD_SERVER=off`: boards then open as plain files, without comments or status.

---

### Comments stay "Saved · waiting for your agent" (or "Sent · waiting for your agent")
- **Automatic push (Claude Code Channels):** Pintaste pushes new comments straight into Claude Code over `notifications/claude/channel`, but Claude Code only wakes on custom development channels when started with:
  ```bash
  claude --dangerously-load-development-channels server:pintaste
  ```
  If you started Claude Code without that flag, notifications are dropped silently and the board falls back to showing a **Send to agent again** button and the copyable prompt after ~10 seconds.
- **Other MCP clients (Cursor, Antigravity, Windsurf, Claude Desktop):** Standard MCP does not let a server wake an idle chat on its own. Ask your agent to `"apply my pintaste board comments"` (MCP prompt `apply-board-comments`), or let it pick them up automatically on its next taste read (`taste_get_collection`, `taste_get_moodboard`, `taste_get_profile` all report waiting comments).
- Your agent needs pintaste's MCP tools to claim and resolve comments. Check that pintaste is in its MCP config (for Antigravity, `~/.gemini/antigravity/mcp_config.json`); `npx pintaste@latest setup --configure-mcp --yes` adds it to every client it finds. An agent that only runs the `pintaste` CLI can read comments with `pintaste comments` but cannot mark them applied.
- The agent must use the same collection: `pintaste comments` prints the slug and the path of `comments.json`.
- Comments need the board page (`pintaste open`, or the MCP tool `taste_open_review`). With `PINTASTE_BOARD_SERVER=off` the board opens as a plain file without the comment layer.
- **Undo** is unavailable while the agent is still working on a batch; it comes back once the agent resolves the comments.

---

### `pintaste measure` or `pintaste check` says no Chrome/Chromium found
Bundled `assets/extract-taste/measure.mjs` launches Chrome/Chromium/Edge/Brave/Playwright headless via CDP. Install Chrome/Chromium or set `CHROME_PATH`:
```bash
CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" pintaste check
```
*(Basic `pintaste sync`, `source.jpg` stitching, OKLCH `digest.json`, and `starter` canvases do **not** require Chrome — only `sharp`. `measure.mjs` also passes `--use-mock-keychain --password-store=basic` so sandboxed/CI runs on macOS avoid Keychain prompts.)*

---

### MCP client doesn't see `pintaste` after `pintaste setup --configure-mcp`
Desktop clients (Claude Desktop, Cursor, Windsurf, Antigravity) read `mcp_config.json` on startup. Fully quit and reopen the client app after running `pintaste setup --configure-mcp`.

### New tools don't show up after a pintaste release
Clients configured by setup 0.6.1 or later launch `npx -y pintaste@latest mcp` and update when they restart. A config written by an earlier setup points at one downloaded copy and stays on that version: run `npx pintaste@latest setup --configure-mcp --yes` once, then restart the client. A hand-written `npx` entry without a version can also run a cached copy; set its package argument to `pintaste@latest`.
