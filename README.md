![pintaste](assets/cover.png)

# pintaste

**Your Pinterest boards already know your taste. Pintaste hands it to your coding agent.**

Point it at any public Pinterest profile, board or section. It reads the pins and writes down what it sees: the colors, the fonts, the corners, the mood. Your agent builds from that instead of the same templated UI every time. No API key, no Pinterest login.

**[Try it in your browser at pintaste.design](https://pintaste.design)**: paste a board link and see what it reads, with nothing to install.

Pintaste runs on your own machine. Your boards, taste files and any tokens stay local; nothing is sent to the maker.

[![CI](https://github.com/MohamedFekryyy/pintaste/actions/workflows/ci.yml/badge.svg)](https://github.com/MohamedFekryyy/pintaste/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-339933.svg)](package.json)
[![MCP Compatible](https://img.shields.io/badge/MCP-stdio%20%26%20HTTP-16d8dd.svg)](docs/MCP.md)
[![Pintaste on Glama](https://glama.ai/mcp/servers/MohamedFekryyy/pintaste/badges/score.svg)](https://glama.ai/mcp/servers/MohamedFekryyy/pintaste)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/pins-dark.png">
  <img src="assets/readme/pins.png" alt="A Pinterest board called Interior, and the taste board Pintaste read from it: five colors, two fonts and two rules" width="840">
</picture>

## Why I made this

I got tired of coding agents shipping the same generic UI every time I started a project. If you care about design, your taste is already sitting on Pinterest: one profile for what you gravitate toward, and boards for each client, app or study.

Two things were in the way. The Pinterest integrations I found wanted a business app review before they would read a single pin. And pasting five hex codes into a prompt says nothing about type weight, empty space, corners, texture or contrast.

Pintaste fixes both. It reads public boards with no login, and it gives your agent a full board to work from, one that stays up to date as you keep pinning.

## Start in a minute

You need [Node.js](https://nodejs.org) 20.9 or later and a public Pinterest board. Pick whichever way suits you.

### Ask your agent

Paste this into Claude Code, Cursor, Codex or any coding agent. It asks for your board link and does the rest.

```text
Install Pintaste in this project.
Ask me for my public Pinterest board link, then run `npx pintaste setup <that link>`.
Then read the board it saved and follow its colors, type and shapes for any UI you build here.
```

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/prompt-dark.png">
  <img src="assets/readme/prompt.png" alt="An agent chat: the prompt pasted in, the setup command it ran, and its answer that the board is saved" width="840">
</picture>

### Or run it yourself

```bash
npx pintaste setup https://www.pinterest.com/<username>/<board>/
```

That one command reads your board, installs the skill your agent uses, and connects any MCP clients it finds on your machine.

<details>
<summary><b>Other ways to install</b></summary>

**Only the skill**, for Claude Code, Codex, Gemini CLI, Cursor or Antigravity:

```bash
npx skills add MohamedFekryyy/pintaste
```

**As a global command:**

```bash
npm i -g pintaste@latest
pintaste --version
```

**As an MCP server in Claude Code:**

```bash
claude mcp add pintaste -- npx -y pintaste@latest mcp
```

**In any other MCP client** that takes a command and arguments:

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

**From source:**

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

**Homebrew `vips` installed?** Pintaste 0.6.2 and later install cleanly next to it. On 0.6.1 or earlier, upgrade, or install with `SHARP_IGNORE_GLOBAL_LIBVIPS=1`.

Something else not working? See [Troubleshooting](docs/TROUBLESHOOTING.md).

</details>

## What you get

- **A taste board.** One page per board in `taste/<board>/`: palette, fonts, type scale, materials, controls and a sample scene, all in live code your agent can read.
- **Rules in plain words.** What the board feels like, what to do and what to avoid, with real numbers behind each one.
- **Tokens you can drop in.** Export to CSS, Tailwind or design tokens JSON.
- **A board that keeps up.** Pin something new and the board updates. Edits you or your agent made are kept.

## Point at what feels off

Explaining a design change in chat is slow. Open the board, click the thing that feels wrong and say so in your own words. If you run Claude Code with channels enabled (`claude --dangerously-load-development-channels server:pintaste`), new comments go straight into your open session and apply automatically. In other agents, tell it to "apply my pintaste board comments" (or let it pick them up the next time it reads your board). Either way, it changes the board and the tokens together, replies under your comment, and saves a new version you can undo.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/comment-dark.png">
  <img src="assets/readme/comment.png" alt="A board page showing its palette, with a comment on the orange swatch and the agent replying that it warmed the accent" width="840">
</picture>

```bash
pintaste open
```

## Everyday commands

| You want to | Run |
| --- | --- |
| Make your whole profile your default taste | `pintaste @<username>` |
| Give one project its own board | `pintaste <board-url>` inside that project |
| See the rules and palette | `pintaste inspect` |
| Open the board and leave comments | `pintaste open` |
| Get tokens for your CSS | `pintaste export --format tailwind` |
| Keep the board updating as you pin | `pintaste watch` |

A board linked inside a project wins there. Everywhere else your agent falls back to your profile.

## What your agent reads

Running `pintaste inspect interior` on a 6-pin board of concrete-and-steel interiors outputs:

```text
Collection: Interior (project)
Status:     starter
Feels:      Photographic: matte surfaces under natural light, hard orthogonal edges, flat planes and a restrained neutral palette; light ground.
Rules:
  - Ground #e7e8e5, ink #0f1b16 14.4:1; no accent hue: emphasis from ink, weight, scale
  - Display Archivo 400 46px, ratio 1.25; body Public Sans 15px; labels Fragment Mono caps
  - Corners: square edges; 0px controls, 0px panels
  - Depth from colour and tone, 0 drop shadows: planes stay flat
  - Keep ~47% of each view as calm ground; one focal object per view
  - Motion: slow daylight fades on opacity and background; no bounce or lift, 480ms
Avoid:      rounded cards, pills and soft SaaS drop shadows; glossy highlights, glass effects and neon glow; introducing saturated colour the board does not have
Palette:    #d2d3cf (ground 25%), #adbfbe (surface 25%), #0f1b16 (ink 9%), #a6a39d (muted 21%), #89877f (muted 20%)
Pieces (9): source, palette, fonts, type-scale, signature, surfaces, controls, application, reading
```

A glossy 3D icon board reads very differently from the same engine: `Luminous Squircle 3D Render · Bimodal · Dark Primary`, Sora / Geist / Geist Mono, a committed dark ground with a light alternate, five measured accents, 12px controls with 55px squircle panels, and spring motion.

<details>
<summary><b>The same board as Tailwind tokens</b></summary>

And `pintaste export interior --format tailwind` gives you a ready-to-drop Tailwind v4 `@theme` block (or `--format css` for every custom property plus helper classes, or `--format tokens` for W3C Design Tokens JSON). Extra accents, alternates, icon radius and shadows are included when the board has them:

```css
@theme {
  --color-ground: #e7e8e5;
  --color-surface: #adbfbe;
  --color-ink: #0f1b16;
  --color-ink-soft: #616965;
  --color-line: rgba(15,27,22,0.11);
  --color-accent: #0f1b16;
  --color-accent-ink: #ffffff;
  --color-accent-text: #0f1b16;
  --color-line-strong: rgba(15,27,22,0.22);
  --font-display: "Archivo", ui-sans-serif, system-ui, -apple-system, sans-serif;
  --font-sans: "Public Sans", ui-sans-serif, system-ui, -apple-system, sans-serif;
  --font-mono: "Fragment Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
  --radius-control: 0px;
  --radius-panel: 0px;
  --spacing-taste: 22px;
  --ease-taste: cubic-bezier(.25,.1,.25,1);
  --shadow-taste-raised: 0 1px 0 rgba(25,28,16,0.06);
  --ease-taste-press: cubic-bezier(.25,.1,.25,1);
}
```

</details>

## Good to know

**Do I need a Pinterest API key?** No. Public profiles, boards and sections work with no login at all.

**What about secret boards?** They work with a Pinterest access token. See [OAuth and hosting](docs/OAUTH_AND_HOSTING.md).

**Do my pins end up in my repo?** No. The pin images are reference material and stay out of git. What your agent keeps is the board and its tokens.

**Which agents does it work with?** Anything that can run a command, read a skill file or talk to an MCP server: Claude Code, Cursor, Codex, Gemini CLI, Windsurf, Antigravity and Claude Desktop among them.

## Under the hood

For the curious. Each part opens.

<details>
<summary><b>The whole pipeline in one diagram</b></summary>

```mermaid
flowchart LR
  P["Pinterest Profile / Board / Section"] -->|"Public HTML + RSS (0 auth) or API v5"| L["Live Diff (TTL + pinSignature)"]
  L -->|"Changed or First Sync"| V["Visual Engine (contact sheet, OKLCH palette, materials, form profile)"]
  V --> C["taste/<slug>/ (starter canvas index.html, digest.json, source.jpg)"]
  L -->|"Unchanged / Within TTL"| C
  C --> A1["CLI (pintaste)"]
  C --> A2["Portable Skill (.agents/skills/pintaste)"]
  C --> A3["Thin Taste MCP (13 tools + ImageContent)"]
  C <-->|"comments.json + live status"| R["Board page (pintaste open)"]
```

</details>

<details>
<summary><b>Reading Pinterest without an API key</b></summary>

Public boards, sections, and profiles require zero credentials. The public client (`src/pinterest/public-client.ts`) fetches the canonical page HTML and its `.rss` feed in parallel using a balanced JSON scanner over `__PWS_INITIAL_PROPS__`, merges pin metadata, upgrades `236x` thumbnails to `736x` (`i.pinimg.com`), follows `pin.it` short links across regional domains (`pinterest.co.uk`, `pinterest.com.au`, `fr.pinterest.com`), and handles 0-pin empty boards gracefully without crashing.

If you need secret or private boards, pass `PINTEREST_ACCESS_TOKEN` (or `PINTEREST_APP_ID` + `PINTEREST_APP_SECRET`). The v5 client (`src/pinterest/v5-client.ts`) and stateless OAuth 2.1 proxy (`src/auth/router.ts`, AES-256-GCM sealed tokens with PKCE `S256`) unlock `v5:board:<id>` and secret boards using the exact same downstream visual pipeline.

</details>

<details>
<summary><b>Measuring the pins and drafting the board</b></summary>

First sync samples up to 25 pins concurrently (with HTTPS host verification on `pinimg.com`/`pinterest.com`, EXIF orientation correction, and bad-image skipping), stitches a numbered 4xN contact sheet (`source.jpg`), and writes normalized high-res copies to `.pins/`.

From those pixels, the taste engine in `src/taste/` measures:
- **Palette:** neutrals by area, accents ranked by how many pins they recur in (so a small colour that shows up on half the board beats one big swatch), observed gradients, harmony and temperature.
- **Materials per pin:** gloss and specular highlights, glass, glow, depth, grain, corner radius ratio and shape class (squircle, pill, sharp, rounded, organic).
- **Text per pin:** rows of small text, how far they spread over the frame and how short they are, which separates interfaces from posters and drawings.
- **Structure:** 64x64 Sobel edge density, orthogonal axis ratio, negative space, luminance spread and surface grain.

These become one **form profile**: the medium (`render`, `photo`, `illustration`, `ui`, `print`, `mixed`), corner model, finish, depth and motion personality, each with the evidence that decided it. Boards with both dark and light pins are kept bimodal instead of averaged into grey.

The synthesizer then commits the ground to the board's dominant mode, keeps measured accents at their measured chroma (only a separate `--taste-accent-text` is lightened or darkened for 4.5:1 contrast), and picks fonts from a scored catalog of about 170 Google Fonts families. Radii, shadows and motion follow the profile. Material tokens such as `--taste-highlight`, `--taste-rim`, `--taste-glass-bg`, `--taste-gradient` and `--taste-grain` appear only when the board actually has that material. The output also includes a 6-step `typeScale` and `Feels / Rules / Avoid` guardrails with concrete numbers.

First sync immediately scaffolds a **live-code `extract-taste` canvas** in `taste/<slug>/index.html`: `Source`, `Palette`, `Fonts` (with the rationale and alternates), `Type scale`, `Signature`, `Materials`, `Controls` (with real `:hover`, `:active`, `:focus-visible` and `prefers-reduced-motion` rules), an `Application` scene for the board's medium, an `Alternate` mode piece for bimodal boards, and a `Reading` piece with the evidence. Signature, Materials and Controls are composed from a primitive library (glass squircle tiles, mesh and grain gradient fields, editorial plates, steel frames, lightbox apertures and more) ranked against the profile, so a glossy icon board and a matte interiors board produce different pieces.

</details>

<details>
<summary><b>Your profile and your projects stay separate</b></summary>

`pintaste` keeps your personal aesthetic separate from individual codebases. Resolution follows strict priority (`src/taste/store.ts`):
1. Project binding in `<repo>/.pintaste.json` (`projectCollections[0]`)
2. Local `<repo>/taste/<slug>/`
3. Direct `--out` directory (`<cwd>/<slug>/` with valid `digest.json`)
4. Global baseline profile in `~/.pintaste/registry.json` (`profileSlug`)
5. Global collections in `~/.pintaste/taste/<slug>/`

Bind a client brand board or interior moodboard to one repo, and your agent reads that board automatically. Open a fresh repo with no `.pintaste.json`, and it falls back to your `@handle` profile taste.

</details>

<details>
<summary><b>Staying in sync without losing your edits</b></summary>

Every `digest.json` records `lastCheckedAt` and a SHA-256 `pinSignature` over the sampled pin IDs and URLs (`src/taste/live.ts`). When any MCP read or `pintaste inspect` runs after `PINTASTE_TTL_SECONDS` (default `60s`), `pintaste` checks Pinterest:
- If pins have not changed, it skips image downloads and bumps `lastCheckedAt`.
- If you added or removed pins on Pinterest, it re-stitches `source.jpg` and recomputes `digest.json`.
- If you (or an agent) removed `Status: starter` to refine `index.html`, `pintaste` preserves your custom HTML untouched unless `--force` is passed, and returns a `liveStatus.canvasDriftNote` letting the agent know the board shifted.

For real-time workflows, run `pintaste watch` in a terminal or set `PINTASTE_POLL_SECONDS > 0` on `pintaste-mcp` to emit MCP `notifications/resources/updated` (for subscribed `digest` and `canvas` URIs) and `notifications/resources/list_changed`.

</details>

<details>
<summary><b>How comments become changes</b></summary>

Explaining a design change in chat is slow. Every board has one page on `127.0.0.1` with a comment button on every piece, so you can point at the thing that feels off ("make the orange warmer and softer, more like ripe mango") and leave it there. Comments land in `taste/<slug>/comments.json`. A status line on the board says what is happening as it happens: reading your pins on the first sync, Draft until an agent refines it, Updating from Pinterest, Applying 2 comments, or Refined · v3.

When you ask your agent to "apply my pintaste board comments" (MCP prompt `apply-board-comments`), it treats each comment as a change to the system, not one swatch: `taste_update_tokens` rewrites the token in the canvas `:root` and in `digest.json` together, so the board and the JSON your agent builds from never drift apart. The page reloads with the new board, each comment shows the agent's one-line reply and a before/after diff, and the result is saved as a new version with one-click undo. Edits made through comments survive later pin syncs.

</details>

<details>
<summary><b>Original textures for agents that can make images</b></summary>

Good design systems are not always flat CSS fills. When `pintaste` runs inside an agent that has image-generation tools or subagents, `SKILL.md` and the MCP server instructions explicitly invite the agent to generate original tactile assets (lime plaster, raw concrete, fine paper grain, brushed metal, woven linen, or custom hero visuals) matched to the extracted `:root` hex/OKLCH palette and lighting rules under `taste/<slug>/generated/`. Reference pins in `source.jpg` and `.pins/` remain strictly gitignored reference material.

</details>

## Reference

<details>
<summary><b>Every CLI command</b></summary>

Full details in [docs/CLI.md](docs/CLI.md).

| Command | What it does |
| --- | --- |
| `pintaste setup [url]` | 1-step wizard: syncs URL, installs `SKILL.md`, configures detected MCP clients (`--no-configure-mcp` to opt out) |
| `pintaste <url-or-@handle>` | Shorthand: syncs profile globally, or links board/section when inside a repo |
| `pintaste sync <url-or-@handle>` | Syncs a public profile, board, section, `pin.it`, or `v5:board:<id>` into `taste/<slug>/` and opens a newly created canvas in your browser (`--open` / `--no-open`) |
| `pintaste link <url-or-slug>` | Binds an existing collection or URL to `.pintaste.json` in the project root |
| `pintaste list` | Lists project-bound and global collections (`--json` supported) |
| `pintaste inspect [slug-or-url]` | Reads `:root` tokens, rules, and palette (`--refresh auto\|force\|cache`) |
| `pintaste open [slug]` | Opens the board on `127.0.0.1:4317`, with comments your agent applies to the board and `digest.json`, and a live status line (`--port`, `--no-open`; `review` is the same command) |
| `pintaste comments [slug]` | Lists the comments on a board with their status and the agent's replies (`--json`) |
| `pintaste export [slug]` | Emits `--format css`, `tailwind` (`@theme`), or W3C `tokens` JSON |
| `pintaste refine [slug]` | Refines canvas via Vision AI (`GEMINI`/`ANTHROPIC`/`OPENAI`), or outputs a ready-to-paste prompt (`--force` to overwrite) |
| `pintaste watch [slug-or-url]` | Polls Pinterest every `--interval` seconds (min 5s, default 60s) and rebuilds on new pins |
| `pintaste measure <cmd> ...` | Runs bundled `extract-taste/measure.mjs` (`site`, `image`, `grid`, `crop`, `pick`, `check`, `shot`) |
| `pintaste check [slug-or-path]` | Validates `index.html` in headless Chrome (`--use-mock-keychain`) against `extract-taste` rules |
| `pintaste install-skill` | Installs `SKILL.md` + `extract-taste` assets into `--project` or `--global` `.agents/skills/pintaste/` |
| `pintaste auth` | Shows API v5 token setup or launches the `/auth` local browser OAuth flow |
| `pintaste mcp [--http]` | Starts the Taste MCP server over `stdio` or stateless Streamable HTTP (`POST /mcp`) |
| `pintaste --version` | Prints the installed version (also `-v`) |

</details>

<details>
<summary><b>The MCP server: tools, resources and prompts</b></summary>

Full details in [docs/MCP.md](docs/MCP.md).

Run `pintaste setup --configure-mcp --yes` to safely merge `mcpServers.pintaste` into Claude Desktop, Cursor, Windsurf, and Antigravity (preserving existing `env` settings and custom/remote entries), or connect Claude Code directly:

```bash
claude mcp add pintaste -- npx -y pintaste@latest mcp
```

Setup run from npm writes `npx -y pintaste@latest mcp`, so clients pick up each new release when they restart (a source checkout points at its own `dist/mcp/stdio.js` instead). Configured before 0.6.1? Run `npx pintaste@latest setup --configure-mcp --yes` once to switch over.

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

- **13 Tools:** `taste_sync_source`, `taste_list_collections`, `taste_get_collection`, `taste_get_moodboard` (returns base64 JPEG `ImageContent` + indexed pin metadata), `taste_get_profile`, `taste_search_pins`, `taste_bind_project`, `taste_check_canvas` (writes solo renders into `taste/<slug>/.check/`), `taste_export_tokens`, and comment mode: `taste_get_comments`, `taste_update_tokens` (board `:root` and `digest.json` in one step), `taste_resolve_comments`, `taste_open_review`
- **Opens new boards:** when a sync creates a board, a local `stdio` server opens its page in your default browser while the pins are still being read, and reports `canvasOpen: { opened, reason, url }`, so the agent either tells you it is open or shows it with its own preview tool (`PINTASTE_OPEN=never` turns this off)
- **3 Resources (subscribable via `resources/subscribe`):** `taste://collections`, `taste://collection/{slug}/canvas`, `taste://collection/{slug}/digest`
- **3 Prompts:** `extract-board-taste`, `apply-project-taste`, `apply-board-comments`

</details>

<details>
<summary><b>Environment variables</b></summary>

Full details in [docs/OAUTH_AND_HOSTING.md](docs/OAUTH_AND_HOSTING.md).

| Variable | Default | Purpose |
| --- | --- | --- |
| `PINTASTE_HOME` | `~/.pintaste` | Global registry and profile cache directory |
| `PINTASTE_TTL_SECONDS` | `60` | Cache freshness window before live reads re-check Pinterest (`0` checks every read) |
| `PINTASTE_POLL_SECONDS` | `0` | Background polling interval in `stdio` MCP mode (`>= 5` when enabled) |
| `PINTASTE_OPEN` | `auto` | Open the board in your browser after a sync: `auto` (only a newly created board), `always`, or `never` |
| `PINTASTE_BOARD_SERVER` | `on` | `off` opens boards as plain files, without the local board server (no comments or live status) |
| `PINTEREST_ACCESS_TOKEN` | unset | Optional Pinterest API v5 bearer token for private/secret boards |
| `PINTEREST_APP_ID` / `PINTEREST_APP_SECRET` | unset | Optional OAuth 2.1 app credentials for `/auth` and hosted Streamable HTTP |
| `GEMINI_API_KEY` / `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | unset | Optional Vision provider keys for `pintaste refine` |
| `PINTASTE_HOST` | `127.0.0.1` | Address the HTTP server listens on: this machine only by default, `0.0.0.0` to accept other machines |
| `PORT` / `REQUIRE_AUTH` / `MCP_AUTH_SECRET` | `3000` / `0` / random | HTTP server port, bearer enforcement, and AES-256-GCM sealing key |

</details>

<details>
<summary><b>All the docs</b></summary>

| Document | Covers |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System diagrams, module map, schemas, live diffing, OAuth 2.1, security model |
| [docs/CLI.md](docs/CLI.md) | Full CLI commands, flags, URL formats, and examples |
| [docs/MCP.md](docs/MCP.md) | Client setup, all 13 tools, comment mode, resources, prompts, and live notifications |
| [docs/TASTE_CANVAS.md](docs/TASTE_CANVAS.md) | `extract-taste` directory anatomy, starter vs. refined lifecycle, commenting on the board, generated textures |
| [docs/OAUTH_AND_HOSTING.md](docs/OAUTH_AND_HOSTING.md) | Secret boards, OAuth 2.1 proxy setup, remote HTTP hosting, env vars |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Homebrew PATH, empty boards, private boards, rate limits, headless Chrome |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Local dev setup, verification command, PR conventions |
| [SECURITY.md](SECURITY.md) | Private vulnerability reporting and trust boundaries |
| [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) | Community guidelines |
| [CHANGELOG.md](CHANGELOG.md) | Release notes for every version |
| [AGENTS.md](AGENTS.md) | Contributor and agent rules (`typecheck && build && test` gate, doc sync) |
| [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | Attributions for vendored and adapted MIT code |

</details>

## Credits and license

Built on the shoulders of two solid MIT projects:
- [`ibelick/skills` (`extract-taste`)](https://github.com/ibelick/skills/tree/main/skills/extract-taste) by Julien Thibeaut: `canvas.js`, `measure.mjs`, and the live-code taste extraction method.
- [`aymandakirgh/pinterest-mcp`](https://github.com/aymandakirgh/pinterest-mcp): stateless OAuth 2.1 proxy and Pinterest API v5 retry/error patterns.

Made by [Fekry Aiad](https://github.com/MohamedFekryyy). Released under the [MIT License](LICENSE).

Pintaste is an independent project. It is not affiliated with, endorsed by or sponsored by Pinterest.
