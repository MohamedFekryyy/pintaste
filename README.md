# pintaste

**Agent-agnostic designer taste extraction and live delivery from Pinterest profiles and collections.**

Turn any Pinterest profile, board, or section into a live-code [`extract-taste`](https://github.com/ibelick/skills/tree/main/skills/extract-taste) canvas (`taste/<slug>/index.html` + numbered contact sheet `source.jpg` + OKLCH `digest.json`) that stays automatically up to date as you pin new references — consumable by **any coding or design agent** via **CLI**, **Portable Agent Skill (`SKILL.md`)**, or **thin Taste MCP server** (`stdio` + stateless Streamable HTTP with OAuth 2.1).

```mermaid
flowchart LR
  P["Pinterest Profile / Board / Section"] -->|"Public HTML + RSS (0 auth) or API v5"| L["Live Diff (TTL + pinSignature)"]
  L -->|"Changed or First Sync"| V["Visual Engine (sharp contact sheet + OKLCH)"]
  V --> C["taste/<slug>/ (source.jpg, digest.json, index.html)"]
  L -->|"Unchanged / Within TTL"| C
  C --> A1["CLI (pintaste)"]
  C --> A2["Portable Skill (.agents/skills/pintaste)"]
  C --> A3["Thin Taste MCP (8 tools + ImageContent)"]
```

---

## Why `pintaste`?

- **Zero-auth public onboarding:** Paste any public Pinterest profile, board, or section URL — no Pinterest Business account, Developer App, or OAuth review required.
- **Visual, not just palette:** Samples up to 25 pins into a numbered 4×N moodboard (`source.jpg`), saves high-res originals into `.pins/`, measures OKLCH palette shares, Sobel edge density, orthogonal grid linearity, negative space, contrast spread, and texture energy (`digest.json`), and synthesizes a **full 8-piece interactive `extract-taste` canvas** (`Source`, `Palette`, `Fonts`, `Type scale`, `Signature`, `Surfaces`, `Controls`, `Application`) on first sync.
- **Drop-in production exports & Vision refine:** Export `css` (`:root`), `tailwind` v4 (`@theme`), or W3C `tokens` JSON via CLI or MCP, or run `pintaste refine` with Gemini/Anthropic/OpenAI vision (or zero-key prompt fallback).
- **Live pin auto-sync:** MCP reads (`taste_get_moodboard`, `taste_get_collection`, `taste_get_profile`, `taste://` resources) and `pintaste inspect` automatically check Pinterest once past `PINTASTE_TTL_SECONDS` (default `60s`), detect newly added pins, re-stitch `source.jpg`, update `digest.json`, and **preserve your refined `index.html`** with a `canvasDriftNote`.
- **Optional background watcher:** Run `pintaste watch` in a terminal or set `PINTASTE_POLL_SECONDS > 0` on `pintaste-mcp` to poll in the background and emit MCP `resources/updated` notifications.
- **Profile vs. collection hierarchy:** Set a designer's **profile** (`@handle`) as global baseline taste (`~/.pintaste/`), and bind specific **collections** to individual project repos (`.pintaste.json` + `taste/<slug>/`).
- **1-step setup & zero-setup MCP calls:** Run `pintaste setup` to sync a URL, install `SKILL.md`, and auto-configure Claude Desktop, Cursor, Windsurf, and Antigravity — or pass any Pinterest URL directly to `pintaste <url>` or `taste_get_moodboard`.

---

## Quickstart (Under 60 Seconds)

### 1. Install & Build

```bash
npm install
npm run build
npm link
```

> **macOS Homebrew Node note:** If `pintaste` is not on your `PATH` after `npm link` (e.g., `/opt/homebrew/Cellar/node/*/bin` is not in your shell `PATH`), symlink both binaries into `~/.local/bin`:
> ```bash
> mkdir -p ~/.local/bin
> ln -sf "$PWD/dist/cli.js" ~/.local/bin/pintaste
> ln -sf "$PWD/dist/mcp/stdio.js" ~/.local/bin/pintaste-mcp
> ```

### 2. Run the 1-Step Setup Wizard

```bash
# Interactive 3-step setup
pintaste setup https://www.pinterest.com/<username>/<board>/

# Or non-interactive 1-liner (installs global SKILL.md + auto-configures detected MCP clients)
pintaste setup https://www.pinterest.com/<username>/<board>/ --yes --configure-mcp
```

### 3. Or Use URL Shorthand Anywhere

```bash
# Inside a project repo: syncs & binds the board to .pintaste.json
pintaste https://www.pinterest.com/<username>/<project-board>/

# Anywhere with a profile URL or @handle: sets your baseline personal taste
pintaste @<username>
```

### 4. Open, Inspect, Refine & Watch Live

```bash
pintaste open               # opens active taste/<slug>/index.html in the browser
pintaste inspect            # live-checks Pinterest if past TTL & prints tokens/rules
pintaste watch              # watches bound collections & auto-updates as you pin
pintaste check              # validates index.html with extract-taste measure.mjs
```

---

## Two Workflows at a Glance

### Designer Workflow (Visual Taste Curation)
1. **Baseline Profile:** Run `pintaste @yourhandle` to establish your personal aesthetic defaults in `~/.pintaste/`.
2. **Project Board:** Inside a repo, run `pintaste https://www.pinterest.com/you/project-board/` to bind a project-specific moodboard via `.pintaste.json`. Even a **0-pin brand-new board** works — it scaffolds a waiting canvas and populates automatically as soon as you save your first pin.
3. **Refine Into Live Code:** Ask any agent *"Refine `taste/<slug>/index.html` using the `pintaste` skill and verify with `pintaste check`"* to upgrade the starter canvas into full `Fonts`, `Type scale`, `Signature`, interactive element states, and an `Application` piece.
4. **Pin Continuously:** Keep adding pins on Pinterest — `pintaste watch` or MCP's `refresh: "auto"` refreshes `source.jpg` and `digest.json` automatically without overwriting your refined `index.html`.

### Agent Workflow (How Any Agent Consumes Taste)
- **Terminal / Coding Agents** (Claude Code, Codex, Cursor, Antigravity, Gemini CLI, OpenCode): Discover `.agents/skills/pintaste/SKILL.md` via progressive disclosure, read `.pintaste.json` → `taste/<slug>/index.html` (`:root` variables, `Feels / Rules / Swaps / Avoid`, element CSS), or call `pintaste inspect --json`.
- **Chat / GUI / Cloud Agents** (Claude Desktop, remote MCP clients): Call `taste_get_moodboard` (receives the stitched `source.jpg` as a native MCP `image` block) and `taste_get_collection` (receives parsed `:root` tokens, rules, pieces, and `liveStatus`). Omitting `slug` automatically resolves the active project collection or global profile; passing a Pinterest URL syncs it on the fly.

---

## Command & MCP Summary

### CLI Commands ([Full CLI Reference](docs/CLI.md))

| Command | Purpose |
| --- | --- |
| `pintaste setup [url]` | 1-step wizard: sync URL, install `SKILL.md`, configure MCP clients |
| `pintaste <url-or-@handle>` | Shorthand: sync profile globally or bind board/section to project |
| `pintaste sync <url-or-@handle>` | Sync a public profile, board, section, or `v5:board:<id>` |
| `pintaste link <url-or-slug>` | Bind a collection to the current project (`.pintaste.json`) |
| `pintaste list` | List project-bound and globally synced collections |
| `pintaste inspect [slug-or-url]` | Inspect `:root` tokens, rules, palette (`--refresh auto\|force\|cache`) |
| `pintaste open [slug]` | Open `taste/<slug>/index.html` in the default browser |
| `pintaste export [slug]` | Export drop-in `--format css\|tailwind\|tokens` from the taste system |
| `pintaste refine [slug]` | Deep-refine canvas with Vision AI (`GEMINI`/`ANTHROPIC`/`OPENAI`) or output prompt |
| `pintaste watch [slug-or-url]` | Poll Pinterest on `--interval` seconds and refresh live |
| `pintaste measure <cmd> ...` | Run bundled `extract-taste/measure.mjs` (`site`, `image`, `crop`, `pick`, `check`) |
| `pintaste check [slug-or-path]` | Validate `taste/<slug>/index.html` against `extract-taste` rules |
| `pintaste install-skill` | Install `SKILL.md` + `extract-taste` assets into `.agents/skills/pintaste/` |
| `pintaste auth` | Configure or launch optional Pinterest API v5 OAuth login |
| `pintaste mcp [--http]` | Run the Taste MCP server over `stdio` or Streamable HTTP |

### MCP Surface ([Full MCP Guide](docs/MCP.md))

- **9 Tools:** `taste_sync_source`, `taste_list_collections`, `taste_get_collection`, `taste_get_moodboard` (returns base64 JPEG `ImageContent`), `taste_get_profile`, `taste_search_pins`, `taste_bind_project`, `taste_check_canvas`, `taste_export_tokens`
- **3 Resources:** `taste://collections`, `taste://collection/{slug}/canvas`, `taste://collection/{slug}/digest`
- **2 Prompts:** `extract-board-taste`, `apply-project-taste`

---

## Documentation

| Document | Contents |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System diagrams, module map, schemas, live sync engine, OAuth 2.1, security model |
| [docs/CLI.md](docs/CLI.md) | Complete CLI commands, flags, URL formats, and practical recipes |
| [docs/MCP.md](docs/MCP.md) | Client configuration, all 8 tools, resources, prompts, and live notifications |
| [docs/TASTE_CANVAS.md](docs/TASTE_CANVAS.md) | How `extract-taste` canvases work, starter vs. refined lifecycle, precedence rules |
| [docs/OAUTH_AND_HOSTING.md](docs/OAUTH_AND_HOSTING.md) | Optional Pinterest API v5 OAuth, secret boards, hosted HTTP server, env vars |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | PATH issues, empty boards, private boards, rate limits, headless Chrome checks |
| [CHANGELOG.md](CHANGELOG.md) | Version history (`0.1.0` → `0.2.1`) |
| [AGENTS.md](AGENTS.md) | Contributor & agent maintenance rules |
| [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | Attributions for vendored and adapted MIT components |

---

## Credits

- [`ibelick/skills` (`extract-taste`)](https://github.com/ibelick/skills/tree/main/skills/extract-taste) by Julien Thibeaut (MIT) — `canvas.js`, `measure.mjs`, and the live-code taste extraction methodology.
- [`aymandakirgh/pinterest-mcp`](https://github.com/aymandakirgh/pinterest-mcp) (MIT) — stateless OAuth 2.1 proxy and Pinterest API v5 retry/error-shaping patterns.

## License

[MIT](LICENSE)
