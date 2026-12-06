# Troubleshooting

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

### `pintaste measure` or `pintaste check` says no Chrome/Chromium found
Bundled `assets/extract-taste/measure.mjs` launches Chrome/Chromium/Edge/Brave/Playwright headless via CDP. Install Chrome/Chromium or set `CHROME_PATH`:
```bash
CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" pintaste check
```
*(Basic `pintaste sync`, `source.jpg` stitching, OKLCH `digest.json`, and `starter` canvases do **not** require Chrome — only `sharp`. `measure.mjs` also passes `--use-mock-keychain --password-store=basic` so sandboxed/CI runs on macOS avoid Keychain prompts.)*

---

### MCP client doesn't see `pintaste` after `pintaste setup --configure-mcp`
Desktop clients (Claude Desktop, Cursor, Windsurf, Antigravity) read `mcp_config.json` on startup. Fully quit and reopen the client app after running `pintaste setup --configure-mcp`.
