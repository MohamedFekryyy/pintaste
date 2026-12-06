![pintaste — Pinterest moodboards to live-code taste canvases for any AI agent](assets/cover.png)

# pintaste

**Agent-agnostic designer taste extraction and live delivery from Pinterest profiles and collections.**

[![CI](https://github.com/MohamedFekryyy/pintaste/actions/workflows/ci.yml/badge.svg)](https://github.com/MohamedFekryyy/pintaste/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-339933.svg)](package.json)
[![MCP Compatible](https://img.shields.io/badge/MCP-stdio%20%26%20HTTP-16d8dd.svg)](docs/MCP.md)

Turn any Pinterest profile, board, or section into a live-code [`extract-taste`](https://github.com/ibelick/skills/tree/main/skills/extract-taste) canvas (`taste/<slug>/index.html` + numbered contact sheet `source.jpg` + OKLCH `digest.json`) that stays automatically up to date as you pin new references — consumable by **any coding or design agent** via **CLI**, **Portable Agent Skill (`SKILL.md`)**, or **thin Taste MCP server** (`stdio` + stateless Streamable HTTP with OAuth 2.1).

```mermaid
flowchart LR
  P["Pinterest Profile / Board / Section"] -->|"Public HTML + RSS (0 auth) or API v5"| L["Live Diff (TTL + pinSignature)"]
  L -->|"Changed or First Sync"| V["Visual Engine (sharp contact sheet + OKLCH + Sobel)"]
  V --> C["taste/<slug>/ (8-piece index.html, digest.json, source.jpg)"]
  L -->|"Unchanged / Within TTL"| C
  C --> A1["CLI (pintaste)"]
  C --> A2["Portable Skill (.agents/skills/pintaste)"]
  C --> A3["Thin Taste MCP (9 tools + ImageContent)"]
```

---

## Why `pintaste`?

- **Zero-auth public onboarding:** Paste any public Pinterest profile, board, or section URL — no Pinterest Business account, Developer App, or OAuth review required.
- **Visual, not just palette:** Samples up to 25 pins into a numbered 4×N moodboard (`source.jpg`), saves high-res originals into `.pins/`, measures OKLCH palette shares, Sobel edge density, orthogonal grid linearity, negative space, contrast spread, and texture energy (`digest.json`), and synthesizes a **full 8-piece interactive `extract-taste` canvas** (`Source`, `Palette`, `Fonts`, `Type scale`, `Signature`, `Surfaces`, `Controls`, `Application`) on first sync.
- **Live pin auto-sync:** Reads via MCP (`taste_get_moodboard`, `taste_get_collection`, `taste_get_profile`, `taste://` resources) or `pintaste inspect` automatically check Pinterest once past TTL (`PINTASTE_TTL_SECONDS`, default `60s`), detect newly added pins, re-stitch `source.jpg`, update `digest.json`, and **preserve your refined `index.html`** with a `canvasDriftNote`.
- **Optional background watcher:** Run `pintaste watch` in a terminal or set `PINTASTE_POLL_SECONDS > 0` on `pintaste-mcp` to poll in the background and emit MCP `resources/updated` notifications.
- **Profile vs. collection hierarchy:** Set a designer's **profile** (`@handle`) as global baseline taste (`~/.pintaste/`), and bind specific **collections** to individual project repos (`.pintaste.json` + `taste/<slug>/`).
- **Image-generation friendly:** When running inside an AI agent with image-generation tools, `pintaste`'s skill and MCP instructions explicitly encourage generating **original** textures (plaster, concrete, grain, metal, fabric) and visuals in the board's exact palette and lighting.
- **Drop-in exports & Vision refine:** Export `css` (`:root`), `tailwind` v4 (`@theme`), or W3C `tokens` JSON via CLI or MCP, or run `pintaste refine` with Gemini/Anthropic/OpenAI vision (or zero-key prompt fallback).

---

## Quickstart (Under 60 Seconds)

### Option A: Zero-Install (`npx` + Portable Skill)

```bash
# 1. Run 1-step setup directly via npx (once published to npm) or from a local link
npx pintaste setup https://www.pinterest.com/<username>/<board>/

# 2. Or install just the portable SKILL.md into any coding agent
npx skills add MohamedFekryyy/pintaste
```

### Option B: From Source (Local Checkout)

```bash
git clone https://github.com/MohamedFekryyy/pintaste.git
cd pintaste
npm install
npm run build
npm link
```

> **macOS Homebrew Node note:** If `pintaste` is not on your `PATH` after `npm link`, symlink both binaries into `~/.local/bin`:
> ```bash
> mkdir -p ~/.local/bin
> ln -sf "$PWD/dist/cli.js" ~/.local/bin/pintaste
> ln -sf "$PWD/dist/mcp/stdio.js" ~/.local/bin/pintaste-mcp
> ```

### URL Shorthand & Live Preview

```bash
# Inside a project repo: syncs & binds the board to .pintaste.json
pintaste https://www.pinterest.com/<username>/<project-board>/

# Anywhere with a profile URL or @handle: sets your baseline personal taste
pintaste @<username>

# Open the 8-piece interactive canvas, export Tailwind tokens, or watch live
pintaste open
pintaste export --format tailwind
pintaste watch
```

---

## Real Output

Running `pintaste inspect interior` on a 6-pin architectural board produces:

```text
Collection: Interior (project)
Status:     starter
Feels:      daylight architectural grid; cool tone (lum 0.628), 47% calm negative space, 56% orthogonal edge alignment
Rules:
  - Ground #ccc9c7 (40% field) with #4b3e2a ink (6.3:1 contrast) and #0e8c90 accent (3% max)
  - Display in Space Grotesk 500 at 38/40 (-0.03em); UI body Inter 14/22
  - Geometry: 2px controls, 4px panels, 1px hairline borders, 20px base rhythm
  - Composition: keep ~47% breathing room; align containers on crisp 90deg structural rules
  - Motion: 180ms cubic-bezier(.16,1,.3,1), subtle <= 4px shift or color-only hover
Avoid:      heavy dark drop shadows or muddy low-contrast grey text; overusing #0e8c90 accent above 10% viewport area; pill-shaped 999px containers or soft bubbly shadows
Palette:    #ccc9c7 (ground 40%), #857e77 (muted 28%), #1f4843 (ink 23%), #4b3e2a (muted 4%), #16d8dd (accent 3%), #139087 (muted 2%)
Pieces (8): source, palette, fonts, type-scale, signature, surfaces, controls, application
```

And `pintaste export interior --format tailwind` emits:

```css
@theme {
  --color-ground: #ccc9c7;
  --color-surface: #e6e4e2;
  --color-ink: #4b3e2a;
  --color-ink-soft: #7c7366;
  --color-line: rgba(0,0,0,.11);
  --color-accent: #0e8c90;
  --color-accent-ink: #ffffff;
  --font-display: "Space Grotesk", ui-sans-serif, system-ui, sans-serif;
  --font-sans: "Inter", ui-sans-serif, system-ui, -apple-system, sans-serif;
  --font-mono: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
  --radius-control: 2px;
  --radius-panel: 4px;
  --spacing-taste: 20px;
  --ease-taste: cubic-bezier(.16,1,.3,1);
}
```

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
| [docs/MCP.md](docs/MCP.md) | Client configuration, all 9 tools, resources, prompts, and live notifications |
| [docs/TASTE_CANVAS.md](docs/TASTE_CANVAS.md) | How `extract-taste` canvases work, generated textures, starter vs. refined lifecycle |
| [docs/OAUTH_AND_HOSTING.md](docs/OAUTH_AND_HOSTING.md) | Optional Pinterest API v5 OAuth, secret boards, hosted HTTP server, env vars |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | PATH issues, empty boards, private boards, rate limits, headless Chrome checks |
| [docs/LAUNCH_CHECKLIST.md](docs/LAUNCH_CHECKLIST.md) | Step-by-step public repo flip, npm publish, release tag, and launch channels |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Local dev setup and pull request guidelines |
| [SECURITY.md](SECURITY.md) | Private vulnerability reporting and security architecture |
| [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) | Community code of conduct |
| [CHANGELOG.md](CHANGELOG.md) | Version history (`0.1.0` → `0.3.0`) |
| [AGENTS.md](AGENTS.md) | Contributor & agent maintenance rules |
| [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | Attributions for vendored and adapted MIT components |

---

## Credits

- [`ibelick/skills` (`extract-taste`)](https://github.com/ibelick/skills/tree/main/skills/extract-taste) by Julien Thibeaut (MIT) — `canvas.js`, `measure.mjs`, and the live-code taste extraction methodology.
- [`aymandakirgh/pinterest-mcp`](https://github.com/aymandakirgh/pinterest-mcp) (MIT) — stateless OAuth 2.1 proxy and Pinterest API v5 retry/error-shaping patterns.

## License

[MIT](LICENSE)
