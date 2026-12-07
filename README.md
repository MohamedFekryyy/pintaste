![pintaste](assets/cover.png)

# pintaste: Pinterest MCP server and CLI for design taste

a pinterest MCP server, CLI, and agent skill that turns any public pinterest profile, board, or section into design taste your coding agent can build from. no API key, no pinterest app review.

i got tired of coding agents shipping the same generic, templated UI every time i started a new project. if you actually care about design, your taste is already sitting on pinterest: one profile for what you gravitate toward, and specific boards for individual clients, apps, and spatial studies.

the problem with normal pinterest integrations is two-fold. first, existing pinterest MCPs behave like API wrappers that force you through a pinterest business app review before pulling a single pin. second, dumping five hex swatches into a prompt does not communicate typography weight, negative space, corner radii, texture, or contrast rules.

`pintaste` fixes both. point it at any public pinterest profile, board, or section (zero login or API keys), and it builds a live-code [`extract-taste`](https://github.com/ibelick/skills/tree/main/skills/extract-taste) canvas (`taste/<slug>/index.html` + `source.jpg` contact sheet + measured `digest.json`) that stays in sync as you pin new references, consumable by any coding or design agent over CLI, a portable `SKILL.md`, or a thin MCP server.

[![CI](https://github.com/MohamedFekryyy/pintaste/actions/workflows/ci.yml/badge.svg)](https://github.com/MohamedFekryyy/pintaste/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-339933.svg)](package.json)
[![MCP Compatible](https://img.shields.io/badge/MCP-stdio%20%26%20HTTP-16d8dd.svg)](docs/MCP.md)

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

## How it works under the hood

Most design-extraction tools either scrape fragile DOM selectors or just compute dominant hex colors. Here is the actual pipeline `pintaste` runs on every collection:

### 1. Hybrid ingestion (zero-auth first, v5 when private)
Public boards, sections, and profiles require zero credentials. The public client (`src/pinterest/public-client.ts`) fetches the canonical page HTML and its `.rss` feed in parallel using a balanced JSON scanner over `__PWS_INITIAL_PROPS__`, merges pin metadata, upgrades `236x` thumbnails to `736x` (`i.pinimg.com`), follows `pin.it` short links across regional domains (`pinterest.co.uk`, `pinterest.com.au`, `fr.pinterest.com`), and handles 0-pin empty boards gracefully without crashing.

If you need secret or private boards, pass `PINTEREST_ACCESS_TOKEN` (or `PINTEREST_APP_ID` + `PINTEREST_APP_SECRET`). The v5 client (`src/pinterest/v5-client.ts`) and stateless OAuth 2.1 proxy (`src/auth/router.ts`, AES-256-GCM sealed tokens with PKCE `S256`) unlock `v5:board:<id>` and secret boards using the exact same downstream visual pipeline.

### 2. Visual measurement and 8-piece canvas synthesis
First sync samples up to 25 pins concurrently (with HTTPS host verification on `pinimg.com`/`pinterest.com`, EXIF orientation correction, and bad-image skipping), stitches a numbered 4xN contact sheet (`source.jpg`), and writes normalized high-res copies to `.pins/`.

From those pixels, `src/taste/analyzer.ts` and `src/taste/synthesizer.ts` measure:
- Perceptual OKLCH color clusters with proportional area shares (`ground`, `surface`, `ink`, `muted`, `accent`).
- 64x64 Sobel edge density (`edgeDensity`), 90-degree orthogonal axis ratio (`gridLinearity`), calm-pixel negative space ratio (`negativeSpaceRatio`), p90-to-p10 luminance spread (`contrastSpread`), and calm-zone surface grain (`textureEnergy`).
- Automatic WCAG AA contrast solving (`>= 4.5:1` for `ink` and `accentInk`), Google Fonts pairing, geometry/motion tokens (`--taste-radius`, `--taste-radius-panel`, `--taste-space`, `--taste-ease`, `--taste-duration`), a 6-step `typeScale`, and explicit `Feels / Rules / Avoid` guardrails.

Instead of leaving you with an empty starter shell, first sync immediately scaffolds an **8-piece live-code `extract-taste` canvas** in `taste/<slug>/index.html`: `Source`, `Palette`, `Fonts`, `Type scale`, `Signature`, `Surfaces`, `Controls` (with real `:hover`, `:active`, `:focus-visible`, and `prefers-reduced-motion` rules), and an original `Application` study built from the extracted tokens.

### 3. Profile vs. project precedence
`pintaste` keeps your personal aesthetic separate from individual codebases. Resolution follows strict priority (`src/taste/store.ts`):
1. Project binding in `<repo>/.pintaste.json` (`projectCollections[0]`)
2. Local `<repo>/taste/<slug>/`
3. Direct `--out` directory (`<cwd>/<slug>/` with valid `digest.json`)
4. Global baseline profile in `~/.pintaste/registry.json` (`profileSlug`)
5. Global collections in `~/.pintaste/taste/<slug>/`

Bind a client brand board or interior moodboard to one repo, and your agent reads that board automatically. Open a fresh repo with no `.pintaste.json`, and it falls back to your `@handle` profile taste.

### 4. Live pin sync without losing your edits
Every `digest.json` records `lastCheckedAt` and a SHA-256 `pinSignature` over the sampled pin IDs and URLs (`src/taste/live.ts`). When any MCP read or `pintaste inspect` runs after `PINTASTE_TTL_SECONDS` (default `60s`), `pintaste` checks Pinterest:
- If pins have not changed, it skips image downloads and bumps `lastCheckedAt`.
- If you added or removed pins on Pinterest, it re-stitches `source.jpg` and recomputes `digest.json`.
- If you (or an agent) removed `Status: starter` to refine `index.html`, `pintaste` preserves your custom HTML untouched unless `--force` is passed, and returns a `liveStatus.canvasDriftNote` letting the agent know the board shifted.

For real-time workflows, run `pintaste watch` in a terminal or set `PINTASTE_POLL_SECONDS > 0` on `pintaste-mcp` to emit MCP `notifications/resources/updated` (for subscribed `digest` and `canvas` URIs) and `notifications/resources/list_changed`.

### 5. Original textures for image-capable agents
Good design systems are not always flat CSS fills. When `pintaste` runs inside an agent that has image-generation tools or subagents, `SKILL.md` and the MCP server instructions explicitly invite the agent to generate original tactile assets (lime plaster, raw concrete, fine paper grain, brushed metal, woven linen, or custom hero visuals) matched to the extracted `:root` hex/OKLCH palette and lighting rules under `taste/<slug>/generated/`. Reference pins in `source.jpg` and `.pins/` remain strictly gitignored reference material.

---

## Install & quickstart

### Via `npx` or portable skill installer

```bash
# Run the 1-step wizard (syncs URL, installs SKILL.md, configures detected MCP clients)
npx pintaste setup https://www.pinterest.com/<username>/<board>/

# Or install only the portable SKILL.md into Claude Code, Codex, Gemini CLI, Cursor, or Antigravity
npx skills add MohamedFekryyy/pintaste
```

### From source

```bash
git clone https://github.com/MohamedFekryyy/pintaste.git
cd pintaste
npm install
npm run build
npm link
```

> **heads up (macOS Homebrew Node):** Homebrew puts global `npm link` binaries inside `/opt/homebrew/Cellar/node/<version>/bin`, which is often missing from your default shell `PATH`. Symlink both binaries into `~/.local/bin` once so `pintaste` and `pintaste-mcp` work anywhere:
> ```bash
> mkdir -p ~/.local/bin
> ln -sf "$PWD/dist/cli.js" ~/.local/bin/pintaste
> ln -sf "$PWD/dist/mcp/stdio.js" ~/.local/bin/pintaste-mcp
> ```

### Day-to-day commands

```bash
# Anywhere: sync your @handle globally as baseline personal taste
pintaste @<username>

# Inside a project repo: syncs & binds the board to .pintaste.json
# (a newly created canvas opens in your browser; add --no-open to skip)
pintaste https://www.pinterest.com/<username>/<project-board>/

# Inspect tokens & rules, open the 8-piece canvas in your browser, export, refine, or watch live
pintaste inspect
pintaste open
pintaste export --format tailwind
pintaste refine
pintaste watch
```

---

## Real output

Running `pintaste inspect interior` on a 6-pin architectural board outputs:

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

And `pintaste export interior --format tailwind` gives you a ready-to-drop Tailwind v4 `@theme` block (or `--format css` for custom properties + helper classes, or `--format tokens` for W3C Design Tokens JSON):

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

## Technical reference

### CLI commands ([docs/CLI.md](docs/CLI.md))

| Command | What it does |
| --- | --- |
| `pintaste setup [url]` | 1-step wizard: syncs URL, installs `SKILL.md`, configures detected MCP clients (`--no-configure-mcp` to opt out) |
| `pintaste <url-or-@handle>` | Shorthand: syncs profile globally, or links board/section when inside a repo |
| `pintaste sync <url-or-@handle>` | Syncs a public profile, board, section, `pin.it`, or `v5:board:<id>` into `taste/<slug>/` and opens a newly created canvas in your browser (`--open` / `--no-open`) |
| `pintaste link <url-or-slug>` | Binds an existing collection or URL to `.pintaste.json` in the project root |
| `pintaste list` | Lists project-bound and global collections (`--json` supported) |
| `pintaste inspect [slug-or-url]` | Reads `:root` tokens, rules, and palette (`--refresh auto\|force\|cache`) |
| `pintaste open [slug]` | Opens `taste/<slug>/index.html` in your default browser |
| `pintaste export [slug]` | Emits `--format css`, `tailwind` (`@theme`), or W3C `tokens` JSON |
| `pintaste refine [slug]` | Refines canvas via Vision AI (`GEMINI`/`ANTHROPIC`/`OPENAI`), or outputs a ready-to-paste prompt (`--force` to overwrite) |
| `pintaste watch [slug-or-url]` | Polls Pinterest every `--interval` seconds (min 5s, default 60s) and rebuilds on new pins |
| `pintaste measure <cmd> ...` | Runs bundled `extract-taste/measure.mjs` (`site`, `image`, `grid`, `crop`, `pick`, `check`, `shot`) |
| `pintaste check [slug-or-path]` | Validates `index.html` in headless Chrome (`--use-mock-keychain`) against `extract-taste` rules |
| `pintaste install-skill` | Installs `SKILL.md` + `extract-taste` assets into `--project` or `--global` `.agents/skills/pintaste/` |
| `pintaste auth` | Shows API v5 token setup or launches the `/auth` local browser OAuth flow |
| `pintaste mcp [--http]` | Starts the Taste MCP server over `stdio` or stateless Streamable HTTP (`POST /mcp`) |

### Pinterest MCP server surface ([docs/MCP.md](docs/MCP.md))

Run `pintaste setup --configure-mcp --yes` to safely merge `mcpServers.pintaste` into Claude Desktop, Cursor, Windsurf, and Antigravity (preserving existing `env` settings and custom/remote entries), or connect Claude Code directly:

```bash
claude mcp add pintaste -- node "/absolute/path/to/dist/mcp/stdio.js"
```

No clone needed: any MCP client that takes a `command` + `args` entry can run the published package with `npx`:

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

The same launch command is described in [`server.json`](server.json) for the [MCP Registry](https://registry.modelcontextprotocol.io) (`io.github.MohamedFekryyy/pintaste`).

- **9 Tools:** `taste_sync_source`, `taste_list_collections`, `taste_get_collection`, `taste_get_moodboard` (returns base64 JPEG `ImageContent` + indexed pin metadata), `taste_get_profile`, `taste_search_pins`, `taste_bind_project`, `taste_check_canvas` (writes solo renders into `taste/<slug>/.check/`), `taste_export_tokens`
- **Opens new canvases:** when a sync creates a canvas, a local `stdio` server opens it in your default browser and reports `canvasOpen: { opened, reason }`, so the agent either tells you it is open or shows it with its own preview tool (`PINTASTE_OPEN=never` turns this off)
- **3 Resources (subscribable via `resources/subscribe`):** `taste://collections`, `taste://collection/{slug}/canvas`, `taste://collection/{slug}/digest`
- **2 Prompts:** `extract-board-taste`, `apply-project-taste`

### Key environment variables ([docs/OAUTH_AND_HOSTING.md](docs/OAUTH_AND_HOSTING.md))

| Variable | Default | Purpose |
| --- | --- | --- |
| `PINTASTE_HOME` | `~/.pintaste` | Global registry and profile cache directory |
| `PINTASTE_TTL_SECONDS` | `60` | Cache freshness window before live reads re-check Pinterest (`0` checks every read) |
| `PINTASTE_POLL_SECONDS` | `0` | Background polling interval in `stdio` MCP mode (`>= 5` when enabled) |
| `PINTASTE_OPEN` | `auto` | Open the canvas in your browser after a sync: `auto` (only a newly created canvas), `always`, or `never` |
| `PINTEREST_ACCESS_TOKEN` | unset | Optional Pinterest API v5 bearer token for private/secret boards |
| `PINTEREST_APP_ID` / `PINTEREST_APP_SECRET` | unset | Optional OAuth 2.1 app credentials for `/auth` and hosted Streamable HTTP |
| `GEMINI_API_KEY` / `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | unset | Optional Vision provider keys for `pintaste refine` |
| `PORT` / `REQUIRE_AUTH` / `MCP_AUTH_SECRET` | `3000` / `0` / random | HTTP server port, bearer enforcement, and AES-256-GCM sealing key |

### Repository docs

| Document | Covers |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System diagrams, module map, schemas, live diffing, OAuth 2.1, security model |
| [docs/CLI.md](docs/CLI.md) | Full CLI commands, flags, URL formats, and examples |
| [docs/MCP.md](docs/MCP.md) | Client setup, all 9 tools, resources, prompts, and live notifications |
| [docs/TASTE_CANVAS.md](docs/TASTE_CANVAS.md) | `extract-taste` directory anatomy, starter vs. refined lifecycle, generated textures |
| [docs/OAUTH_AND_HOSTING.md](docs/OAUTH_AND_HOSTING.md) | Secret boards, OAuth 2.1 proxy setup, remote HTTP hosting, env vars |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Homebrew PATH, empty boards, private boards, rate limits, headless Chrome |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Local dev setup, verification command, PR conventions |
| [SECURITY.md](SECURITY.md) | Private vulnerability reporting and trust boundaries |
| [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) | Community guidelines |
| [CHANGELOG.md](CHANGELOG.md) | Release notes (`0.1.0` to `0.3.1`) |
| [AGENTS.md](AGENTS.md) | Contributor and agent rules (`typecheck && build && test` gate, doc sync) |
| [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | Attributions for vendored and adapted MIT code |

---

## Credits & license

Built on the shoulders of two solid MIT projects:
- [`ibelick/skills` (`extract-taste`)](https://github.com/ibelick/skills/tree/main/skills/extract-taste) by Julien Thibeaut: `canvas.js`, `measure.mjs`, and the live-code taste extraction method.
- [`aymandakirgh/pinterest-mcp`](https://github.com/aymandakirgh/pinterest-mcp): stateless OAuth 2.1 proxy and Pinterest API v5 retry/error patterns.

Made by [Fekry Aiad](https://github.com/MohamedFekryyy). Released under the [MIT License](LICENSE).
