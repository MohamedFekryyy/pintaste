# pintaste

**Agent-agnostic designer taste extraction and live delivery from Pinterest profiles and collections.**

Turn any Pinterest profile, board, or section into a live-code [`extract-taste`](https://github.com/ibelick/skills/tree/main/skills/extract-taste) canvas (`taste/<slug>/index.html` + numbered contact sheet `source.jpg` + OKLCH `digest.json`) that stays automatically up to date as you pin new references — consumable by **any coding or design agent** via **CLI**, **Portable Agent Skill (`SKILL.md`)**, or **thin Taste MCP server** (`stdio` + stateless Streamable HTTP with OAuth 2.1).

## Why `pintaste`?

- **1-Step Setup & URL Shorthand:** Run `pintaste setup` to sync your Pinterest URL, install `SKILL.md`, and auto-configure Claude Desktop / Cursor / Windsurf / Antigravity MCP configs — or just run `pintaste <pinterest-url>` anywhere.
- **Live Pin Auto-Sync:** Reads via MCP (`taste_get_moodboard`, `taste_get_collection`, `taste_get_profile`, `taste://` resources) or `pintaste inspect` automatically check Pinterest once past TTL (`PINTASTE_TTL_SECONDS`, default `60s`), detect newly added pins, re-stitch `source.jpg`, update `digest.json`, and **preserve your refined `index.html`** with a `canvasDriftNote`.
- **Optional Live Watcher:** Run `pintaste watch` or set `PINTASTE_POLL_SECONDS` on `pintaste-mcp` to poll in the background and emit MCP `resources/updated` notifications.
- **Zero-Setup MCP Calls:** Pass a Pinterest URL directly to `taste_get_moodboard` / `taste_get_collection`, or omit `slug` to auto-resolve the current project's bound collection (`.pintaste.json`) or global profile.
- **Zero-Auth Public Onboarding + Optional OAuth 2.1:** Public profiles, boards, and sections work out of the box with no Pinterest Developer App; optional Pinterest API v5 OAuth unlocks secret boards.

---

## Quickstart

```bash
npm install
npm run build
npm link   # exposes `pintaste` and `pintaste-mcp` (if Homebrew Node's bin isn't in PATH, symlink into ~/.local/bin)
```

### 1-Step Wizard

```bash
pintaste setup https://www.pinterest.com/<username>/<board>/
# Or non-interactive:
pintaste setup https://www.pinterest.com/<username>/ --yes --configure-mcp
```

### URL Shorthand (anywhere)

```bash
# Inside a project repo: syncs & binds the board to .pintaste.json
pintaste https://www.pinterest.com/<username>/<project-board>/

# Anywhere with a profile URL or @handle: sets your baseline personal taste
pintaste @<username>
```

### Open, Inspect & Watch Live

```bash
pintaste open               # opens the active project/profile canvas in browser
pintaste inspect            # live-checks Pinterest if past TTL & prints tokens/rules
pintaste watch              # watches bound collections & auto-updates as you pin
pintaste check              # validates index.html with extract-taste measure.mjs
```

---

## CLI Reference

| Command | Purpose |
| --- | --- |
| `pintaste setup [url]` | 1-step wizard: sync URL, install `SKILL.md`, and configure detected MCP clients |
| `pintaste <url-or-@handle>` | Shorthand: sync profile globally or bind board/section to current project |
| `pintaste sync <url-or-@handle>` | Sync a public profile, board, section, or `v5:board:<id>` |
| `pintaste link <url-or-slug>` | Bind a collection to the current project (`.pintaste.json`) |
| `pintaste list` | List project-bound and globally synced collections |
| `pintaste inspect [slug-or-url]` | Inspect `:root` tokens, rules, palette (`--refresh auto\|force\|cache`) |
| `pintaste open [slug]` | Open `taste/<slug>/index.html` in the browser (defaults to active collection) |
| `pintaste watch [slug-or-url]` | Poll Pinterest on `--interval` seconds and refresh `source.jpg` + `digest.json` live |
| `pintaste measure <cmd> ...` | Run bundled `extract-taste/measure.mjs` (`site`, `image`, `crop`, `pick`, `check`) |
| `pintaste check [slug-or-path]` | Validate `taste/<slug>/index.html` against `extract-taste` rules |
| `pintaste install-skill` | Install `SKILL.md` + `extract-taste` assets into `.agents/skills/pintaste/` |
| `pintaste auth` | Configure or launch optional Pinterest API v5 OAuth login |
| `pintaste mcp [--http]` | Run the Taste MCP server over `stdio` or Streamable HTTP |

---

## MCP Setup

### Auto-Configured or Manual Stdio

`pintaste setup --configure-mcp` merges `pintaste` safely into Claude Desktop, Cursor, Windsurf, and Antigravity. For Claude Code:

```bash
claude mcp add pintaste -- node "/absolute/path/to/dist/mcp/stdio.js"
```

Optional environment variables:
- `PINTASTE_TTL_SECONDS=60` — freshness TTL before auto-checking Pinterest (`0` = always check live)
- `PINTASTE_POLL_SECONDS=0` — background polling interval in `stdio` mode (`> 0` emits `resources/updated`)
- `PINTEREST_ACCESS_TOKEN` — optional Pinterest API v5 token for secret/private boards

### Streamable HTTP (with optional OAuth 2.1)

```bash
npm run start:http
# MCP endpoint: POST http://localhost:3000/mcp
# OAuth login:  GET  http://localhost:3000/auth
```

### MCP Surface (8 Tools + Live Resources + Prompts)

- **Tools:** `taste_sync_source`, `taste_list_collections`, `taste_get_collection` (slug optional, accepts URL, `refresh`), `taste_get_moodboard` (slug optional, accepts URL, `refresh`, returns base64 JPEG `ImageContent`), `taste_get_profile` (`refresh`), `taste_search_pins` (`refresh`), `taste_bind_project`, `taste_check_canvas` (slug optional)
- **Resources:** `taste://collections`, `taste://collection/{slug}/canvas` (live), `taste://collection/{slug}/digest` (live)
- **Prompts:** `extract-board-taste`, `apply-project-taste`

---

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md) — End-to-end pipeline, live freshness & watcher model, MCP auto-configurator, and security model
- [CHANGELOG.md](CHANGELOG.md) — Version history and release notes
- [AGENTS.md](AGENTS.md) — Contributor & agent maintenance checklist
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) — Attributions for vendored and adapted MIT components

## Credits

- [`ibelick/skills` (`extract-taste`)](https://github.com/ibelick/skills/tree/main/skills/extract-taste) by Julien Thibeaut (MIT) — `canvas.js`, `measure.mjs`, and the live-code taste extraction methodology.
- [`aymandakirgh/pinterest-mcp`](https://github.com/aymandakirgh/pinterest-mcp) (MIT) — stateless OAuth 2.1 proxy and Pinterest API v5 retry/error-shaping patterns.

## License

[MIT](LICENSE)
