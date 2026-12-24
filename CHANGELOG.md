# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.9.1] - 2026-12-24

### Fixed
- **UI and typography boards are no longer read as illustration (`src/taste/materials.ts`).** Each pin was shrunk to 192px before looking for text, which erased interface labels, so screens and posters scored as flat drawings. Text rows are now measured at 800px, and the medium comes from weights fitted on hand-labelled pins instead of hand-set scores. `PinMaterialMetrics.textScore` is replaced by `textGlyphs`, `textSpread` and `shortRowShare`, and `mediumScores` are now probabilities that add up to 1.

## [0.9.0] - 2026-12-16

### Security
- **Board server internal endpoints require a local bearer token (`src/taste/board-server.ts`, `src/taste/review.ts`).** The board server now writes a random 256-bit token into `board-server.json` (mode `0600`) and requires `Authorization: Bearer <token>` on `/__pintaste/api/events`, `/__pintaste/api/boards`, and `/__pintaste/api/shutdown`. Browser requests carrying `Origin` or `Sec-Fetch-Site` are refused on those endpoints, preventing webpages or scripts from hijacking comment push or registering arbitrary folders.
- **Board pages are served with a strict Content-Security-Policy and trusted `canvas.js`.** Served `index.html` pages set `script-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'`. Arbitrary `.js` / `.mjs` files in `taste/<slug>/` are no longer served, and `canvas.js` always comes from Pintaste's own bundled copy, so a cloned repo cannot run inline or tampered scripts on the board server origin. Cross-site `Sec-Fetch-Site` requests are refused on board API routes.

### Added
- **Direct board-to-agent comment push (`src/taste/channel-bridge.ts`, `src/taste/review.ts`, `src/mcp/server.ts`, `src/mcp/stdio.ts`, `src/cli.ts`):** the local board server exposes an authenticated SSE stream (`GET /__pintaste/api/events`, excluded from idle-timeout tracking) and `POST /<board>/__pintaste/api/nudge`. Running `stdio` MCP servers (`pintaste mcp` and `pintaste-mcp`) subscribe to it, declare `capabilities.experimental["claude/channel"]`, and push new board comments straight into connected Claude Code sessions via `notifications/claude/channel`, routing to the matching project session when multiple sessions are open.
- **`taste://collection/{slug}/comments` MCP resource:** subscribable JSON resource for a board's `comments.json`. Subscribed clients receive `notifications/resources/updated` when a comment is posted.
- **`PINTASTE_CHANNEL=auto|on|off` (`src/config.ts`):** controls direct channel push in `stdio` MCP mode (default `auto`: pushes to Claude Code or clients advertising `claude/channel`).

### Changed
- **Comments panel (`assets/review/review.js`):** removed the duplicate board-name subtitle and static footer blurb, and unified the `Comments` pill button and panel into one container that morphs open and closed (collapsing to a quick fade under `prefers-reduced-motion`). When a push-capable channel is connected, new comments show `"Sent to your agent"` with the copy-prompt box hidden; if still open after 10 seconds, the panel offers **Send to agent again**, the copyable phrase, and the Claude Code channel flag.
- **Pending comments on taste reads (`src/mcp/server.ts`):** `taste_get_collection`, `taste_get_moodboard`, and `taste_get_profile` include `comments` counts and `pendingCommentsNote` when open comments are waiting.
- **`pintaste mcp` parity (`src/cli.ts`):** `pintaste mcp` wires up the comment bridge, optional `PINTASTE_POLL_SECONDS` watcher, and `SIGINT`/`SIGTERM` shutdown just like `pintaste-mcp`.

## [0.8.0] - 2026-12-16

### Security
- **Undo and snapshot cleanup stay inside `taste/<slug>/.history/`.** They used the snapshot name from `comments.json` as a path without checking it. That file is committed, so a cloned repo could make Undo delete a folder elsewhere on your machine. Names Pintaste did not generate are now ignored, and a `.history` that links elsewhere is refused.
- **zod 4.6.7**, which fixes a memory exhaustion flaw ([GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)). One oversized request could tie up the HTTP server. The upgrade only helps lists with a maximum length, so every list a tool accepts is now capped at 500 items, and the HTTP server refuses request bodies over 1 MB (it was 12 MB). Pintaste now needs `@modelcontextprotocol/sdk` 1.23 or later, the first version that accepts zod 4.

### Changed
- **The HTTP server listens on `127.0.0.1` by default.** It used to accept connections from the whole network, with no login unless `REQUIRE_AUTH=1`. If you host Pintaste for other machines or in a container, set the new `PINTASTE_HOST=0.0.0.0`. `pintaste auth` uses the same server.

## [0.7.2] - 2026-12-15

### Changed
- The README says Pintaste runs on your own machine and that boards, taste files and tokens stay local.
- The README links the browser demo at [pintaste.design](https://pintaste.design) and the Glama listing, and says the project is not affiliated with Pinterest. The npm homepage now points to the site.
- Releases also publish `server.json` to the official MCP Registry (`.github/workflows/mcp-registry.yml`), so its entry follows npm.

### Fixed
- Retrying a release no longer adds another copy of the generated notes to its GitHub release page (`.github/workflows/release.yml`).

## [0.7.1] - 2026-12-15

### Changed
- **README rewritten for people first:** a plain opening, the install up top with a prompt to paste into your agent beside the `npx` command, three figures (`assets/readme/`, light and dark), and the technical sections kept in full under collapsible "Under the hood" and "Reference" blocks.

## [0.7.0] - 2026-12-14

### Changed
- **One board, not two:** every board now has a single page, the one with comments. A shared local board server (`src/taste/board-server.ts`) serves every board at `http://127.0.0.1:4317/<slug>-<id>/`. Syncs, `pintaste open` and agents start it on demand and reuse it, and it stops by itself about 30 minutes after the last board tab closes. Before, a sync opened the plain `index.html` and comments needed a separate `pintaste review` server, so people saw a board without comments.
- **`pintaste open` is the comment board** and no longer blocks the terminal; `pintaste review` is now the same command. `--json` adds `url`, `canvasPath` and `opened`. `taste_open_review` opens the same page and returns its URL.
- **A first sync opens the board while it is still reading the pins**: the page shows the steps (found pins, collecting, measuring, writing the first draft) and turns into the board when it is ready.
- `canvasOpen` results add `url` when the board opened on the board server.

### Added
- **Live status line on the board (`assets/review/review.js`)**: says what is happening as it happens: Draft (with what to ask the agent), Updating from Pinterest, Updated from Pinterest with the number of new pins, Your agent is refining this board, Applying N comments, N comments waiting, and Refined · vN.
- **Comments say who picks them up:** while comments wait, the board and the comments panel say the agent picks them up when asked, with a copy button for "Apply my pintaste board comments". Before, a comment sat at "Waiting for your agent" with no hint that nothing was coming until the agent was asked.
- **`taste/<slug>/.activity.json` (`src/taste/activity.ts`)**: syncs, live refreshes, `pintaste refine` and `taste_get_moodboard` on a starter record what is happening; entries expire so a crash never leaves a stuck status. Gitignored and never served.
- **`PINTASTE_BOARD_SERVER=off`**: never start the board server; boards open as plain files.

## [0.6.2] - 2026-12-14

### Added
- **`pintaste --version` / `-v` (`src/cli.ts`)**: prints the installed version from `package.json`. Before, both printed "Unknown command".

### Fixed
- **`pintaste: permission denied` after a global install**: `tsc` writes `dist/cli.js` and `dist/mcp/stdio.js` as `0644`, and 0.6.1 was packed that way. A `postbuild` step (`scripts/make-bin-executable.mjs`) now marks every `bin` target executable, so the packed tarball carries `0755`. A test checks the built modes.
- **Global install fails on Macs with Homebrew `vips`**: upgraded `sharp` from 0.34 to 0.35, which has no install script and always loads its prebuilt binary with bundled libvips. `sharp@0.34` tried to build from source whenever `pkg-config` found libvips 8.17.3 or later (Homebrew ships 8.18) and stopped the install with "Please add node-addon-api to your dependencies". `engines.node` is now `>=20.9.0`, matching sharp 0.35. See `docs/TROUBLESHOOTING.md` for the `SHARP_IGNORE_GLOBAL_LIBVIPS=1` workaround on older versions.

## [0.6.1] - 2026-12-08

### Changed
- **`pintaste setup` keeps MCP clients up to date (`src/setup/mcp-clients.ts`)**: when run from npm, setup configures Claude Desktop, Cursor, Windsurf and Antigravity to launch `npx -y pintaste@latest mcp`, so clients pick up each release on restart. Earlier versions wrote the absolute path of the downloaded copy, which stayed on that version and broke if the npx cache was cleared. Running setup again moves those entries, and README-style `npx -y pintaste mcp` entries, over to `pintaste@latest` while keeping `env` and other fields; entries pinned to a specific version are left alone. A source checkout still points clients at its own `dist/mcp/stdio.js`.
- The Claude Code one-liner printed by setup follows the same rule.

## [0.6.0] - 2026-12-08

### Added
- **Comment mode (`src/taste/comments.ts`)**: people can comment on pieces of their taste board, and their agent applies each comment to the board (`index.html`) and the taste JSON (`digest.json`) together. Comments, the agent's replies and changes, the board version and edit overrides live in `taste/<slug>/comments.json`; snapshots for undo live in `taste/<slug>/.history/` (last 20 kept, gitignored).
- **`pintaste review [slug]` (`src/taste/review.ts`, `assets/review/review.js`)**: serves the board on `127.0.0.1:4317` with a comment button on every piece and a minimal comments panel. The page shows each comment's status (waiting, working, applied, declined, undone), the agent's reply and a before/after diff with swatches. It reloads when the agent rewrites the board, saves each applied batch as a new version, and offers one-click **Undo**.
- **`pintaste comments [slug]`**: lists the comments on a board with their status and replies (`--json` for the full state).
- **MCP tools `taste_get_comments`, `taste_update_tokens`, `taste_resolve_comments`, `taste_open_review`** (13 tools total) and the **`apply-board-comments`** prompt. `taste_update_tokens` rewrites `--taste-*` tokens in the canvas `:root` and `designSystem.tokens` in one step, and adds or removes `designSystem.rules` / `designSystem.avoid` lines. `taste_get_collection` now reports waiting comments under `comments`.

### Changed
- **Syncs keep comment edits**: token, rule and avoid edits made through comments are re-applied whenever a sync rebuilds `digest.json`, and a starter canvas with applied comments is protected from regeneration like a refined canvas.
- **`taste/<slug>/.gitignore`** also ignores `.history/`.

### Security
- The review server binds to `127.0.0.1` only, answers only its own `127.0.0.1` / `localhost` host, refuses cross-origin and non-JSON writes, caps request bodies at 16 KB, and never serves dotfiles. Token edits accept only `--taste-*` names and plain CSS values, so comments cannot inject markup or rules into the canvas.

## [0.5.0] - 2026-12-07

### Added
- **Board form profile (`src/taste/profile.ts`, `src/taste/materials.ts`)**: every pin is measured for gloss, specular highlights, glass, glow, depth, grain, corner radius and shape. The board is then read as a medium (`render`, `photo`, `illustration`, `ui`, `print`, `mixed`), a corner model, a material model, a depth model and a motion personality. Each choice keeps the evidence behind it, and the result is stored as `digest.form`.
- **Recurring accents and observed gradients (`src/taste/palette.ts`)**: accents are ranked by how many pins they appear in (`pinCoverage`) instead of raw area, and gradients are recorded as hue sweeps or tonal ramps. These are stored as `digest.accents`, `digest.gradients`, `digest.harmony` and `digest.hueDiversity`.
- **Font catalog (`src/taste/fonts-catalog.ts`, `src/taste/fonts.ts`)**: about 170 Google Fonts families with style vectors, scored against a target style derived from the board and nudged by medium. The design system records a rationale, alternates per role and a type voice (scale ratio, weights, tracking, label case).
- **Primitive library (`src/taste/primitives.ts`)**: Signature, Materials and Controls are composed from primitives ranked against the form profile. The library includes glass squircle tiles, aura widgets, mesh and grain gradient fields, editorial plates, steel frames, lightbox apertures, flat shape sets and more. The Application scene and its copy follow the medium.
- **Board-specific tokens**: `--taste-accent-2..5`, `--taste-accent-text`, `--taste-ground-alt` / `--taste-ink-alt` for bimodal boards, `--taste-radius-icon`, `--taste-stroke`, `--taste-shadow` / `--taste-shadow-raised`, press easing, and material tokens (`--taste-highlight`, `--taste-rim`, `--taste-glow`, `--taste-glass-bg`, `--taste-gradient`, `--taste-grain`). Material tokens are added only when the board measures that material.
- **`alternate` and `reading` canvas pieces**: bimodal boards get an alternate-mode piece. Every starter canvas ends with a `Reading` piece listing the evidence, and its header has a `Reading:` line.

### Changed
- **Ground, accents and contrast**: the ground commits to the board's dominant mode instead of averaging dark and light pins into grey. Measured accents keep their chroma, and contrast fixes move OKLCH lightness on a separate text variant only.
- **Rules and feels**: rules describe radii, shadows, type and motion with concrete numbers instead of restating edge and negative-space diagnostics. The archetype now names finish, corners and medium (for example `Matte Orthogonal Photographic · Daylight`).
- **Exports**: Tailwind and W3C token exports include the extra accents, alternates, icon radius, shadows and press easing when present.
- **Refine prompt and MCP instructions**: the prompt and instructions describe the new pieces and tokens, and tell agents to treat the form reading and starter fonts as hypotheses to confirm by eye.

## [0.4.0] - 2026-12-07

### Added
- **Auto-Open New Canvases (`src/taste/open.ts`, `src/taste/sync.ts`, `src/cli.ts`, `src/mcp/server.ts`, `src/setup/wizard.ts`)**: a sync that creates `taste/<slug>/index.html` for the first time now opens it in the default browser. This covers `pintaste sync`, `link`, `setup`, the URL shorthand, and the MCP tools `taste_sync_source`, `taste_bind_project`, and first syncs through `taste_get_collection` / `taste_get_moodboard`. Re-syncs and live refreshes do not open anything.
- **`PINTASTE_OPEN` and `--open` / `--no-open`**: `auto` (default) opens only a newly created canvas, `always` opens on every sync, `never` opens nothing. Nothing opens in CI, over SSH, on Linux without a display, or from the Streamable HTTP server.
- **`canvasCreated` and `canvasOpen: { opened, reason }` in results**: CLI `--json` output and MCP tool results report whether the canvas was opened, and the server instructions and `SKILL.md` tell agents to show `canvasPath` with their own preview tool when it was not.

### Fixed
- **`pintaste open` on Windows**: uses `explorer.exe` instead of spawning the `start` shell builtin, which is not an executable.

## [0.3.2] - 2026-12-07

### Added
- **MCP Registry Metadata (`server.json`, `package.json`)**: added a repo-root `server.json` and matching `mcpName` (`io.github.MohamedFekryyy/pintaste`) so the server can be published to the official MCP Registry; it launches the stdio server with `npx pintaste mcp`. `test/release-metadata.test.js` keeps `server.json`, `package.json`, and `MCP_SERVER_VERSION` in sync.
- **`npx` Client Configuration (`README.md`, `docs/MCP.md`)**: documented a no-install `mcpServers` entry (`"command": "npx", "args": ["-y", "pintaste", "mcp"]`).

### Changed
- **Package & README Wording**: the README title, npm description, and keywords now say plainly what the project is: a Pinterest MCP server, CLI, and agent skill.

## [0.3.1] - 2026-12-06

### Fixed
- **Headless Chrome Keychain & Temp Cleanup (`assets/extract-taste/measure.mjs`, `src/cli.ts`)**: passed `--use-mock-keychain --password-store=basic` to Chrome so sandboxed/CI runs with redirected `HOME` never trigger macOS Keychain prompts, and fixed `pintaste check` leaking temporary directories on exit.
- **Path Traversal, SSRF & Atomic Store Hardening (`src/taste/store.ts`, `src/pinterest/url.ts`, `src/taste/contact-sheet.ts`, `src/mcp/http.ts`)**: added `isSafeCollectionSlug()` + root confinement in `resolveCollectionPaths()`, atomic JSON writes + file locks for concurrent `registry.json`/`.pintaste.json`/`digest.json` updates, malformed registry entry tolerance, URL segment/userinfo/port validation, HTTPS Pinterest CDN confinement for image downloads, 80-char slug cap, and JSON error handling in HTTP MCP.
- **Taste Engine, Synthesizer, Canvas & Export Correctness (`src/taste/analyzer.ts`, `src/taste/synthesizer.ts`, `src/taste/canvas.ts`, `src/taste/export.ts`, `src/taste/refine.ts`)**: fixed EXIF-rotated portrait orientation & 16-bit sRGB handling, guaranteed WCAG AA `>= 4.5:1` contrast across all polarities, added word-boundary font selection, eliminated canvas parser ReDoS while supporting minified `:root` and apostrophes cleanly (and unescaping `<=` in rules), neutralized CSS `*/` comment breakouts, exported real W3C font family names, added `--force` protection + compact digest summary + truncation/prose-fence guards to `refineTasteCanvas()`, and ensured dense sequential `.pins/` index alignment with stale-pin cleanup.
- **Live Sync, Watcher & MCP Compliance (`src/taste/live.ts`, `src/taste/sync.ts`, `src/taste/watcher.ts`, `src/mcp/server.ts`, `src/mcp/stdio.ts`)**: preserved `sampleLimit` across live refreshes, disambiguated colliding board slugs across users, restored missing `source.jpg` on unchanged live checks, guarded `watcher.onUpdate` after `stop()`, updated MCP `readOnlyHint` annotations, implemented `resources/subscribe` & `resources/unsubscribe`, fixed `taste_check_canvas` persistent `.check/` screenshots, fixed `taste_search_pins` URL matching and `taste_bind_project` unknown-slug errors, and fixed `pintaste-mcp` `SIGINT`/`SIGTERM` shutdown.
- **Setup Wizard, Skill Installer & Workflow CI (`src/setup/`, `src/skill/install.ts`, `src/cli.ts`, `.github/workflows/release.yml`, `skills/pintaste/SKILL.md`)**: added `--no-configure-mcp`/`--configure-mcp=false`, isolated bad client config errors without aborting remaining clients, safely merged existing `mcpServers.pintaste` `env`/settings, detected `--agents-md` taste heading precisely, fixed release workflow `NODE_AUTH_TOKEN` check, removed internal `docs/LAUNCH_CHECKLIST.md`, trimmed unused internal exports, and updated `SKILL.md` to reflect 8-piece starter canvases.

## [0.3.0] - 2026-12-06

### Added
- **Deep Pixel Analysis & Taste Synthesizer (`src/taste/analyzer.ts`, `src/taste/synthesizer.ts`)**: measures Sobel edge density, orthogonal grid linearity, negative-space ratio, contrast spread, and texture energy (`VisualSignals`); computes WCAG-contrasted surface/ink tokens, tailored Google Fonts pairings, geometry/motion tokens, 6-step `typeScale`, and concrete `archetype` / `rules` / `avoid` guardrails (`SynthesizedDesignSystem`).
- **Full 8-Piece Interactive Canvas (`src/taste/canvas.ts`)**: every synced board now immediately scaffolds `source`, `palette`, `fonts`, `type-scale`, `signature`, `surfaces`, `controls`, and `application` `<template>` pieces with loaded Google Fonts and real interactive states (`:hover`, `:active`, `:focus-visible`, `prefers-reduced-motion`).
- **Drop-In Token Exporter (`src/taste/export.ts`)**: added `pintaste export [slug] --format css|tailwind|tokens` and MCP tool `taste_export_tokens` (9 tools total).
- **Optional Vision AI Deep-Refine (`src/taste/refine.ts`)**: added `pintaste refine [slug]` supporting `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, and `OPENAI_API_KEY` (with a zero-key multimodal agent prompt fallback).
- **Generated Texture & Asset Guidance**: updated `skills/pintaste/SKILL.md`, `src/mcp/server.ts`, `src/taste/refine.ts`, and `docs/TASTE_CANVAS.md` so image-generation-capable agents synthesize original textures (plaster, concrete, grain, metal, fabric) and visuals matching the board's taste.
- **20-Case End-to-End Test Suite (`test/e2e-20-cases.test.js`)**: full E2E coverage across agent archetypes (Claude Code, Claude Desktop, Cursor, Windsurf, Antigravity, remote Streamable HTTP, OAuth 2.1, image-generation-capable agents), profile vs. multi-project precedence, live pin auto-sync, refined canvas protection, empty boards, offline fallback, corrupt images, WCAG AA contrast, XSS/path-traversal defense, real headless Chrome `measure.mjs check`, and live MCP resources.
- **Public Open-Source & npm Release Readiness**: added `assets/cover.png` (1280×640 hero banner), `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `.github/ISSUE_TEMPLATE/*`, `.github/PULL_REQUEST_TEMPLATE.md`, `.github/workflows/release.yml`, `docs/LAUNCH_CHECKLIST.md`, npm `package.json` metadata, and README showcase polish.

### Fixed
- **HTML Comment Escaping (`src/taste/canvas.ts`)**: `safeCommentText()` now escapes `<` and `>` inside the `TASTE` metadata comment so crafted board titles cannot close comments or inject markup.
- **Balanced `__PWS_INITIAL_PROPS__` Parsing & Network Errors (`src/pinterest/public-client.ts`)**: switched from lazy regex to balanced JSON brace scanning (handling `</script>` inside pin strings) and propagated real network errors instead of generic empty messages when offline.
- **Ephemeral Port `0` Support (`src/config.ts`, `src/mcp/http.ts`)**: `parsePort` now accepts `0`, and `createHttpApp` / `startHttpServer` return Express/HTTP server handles cleanly.

## [0.2.1] - 2026-12-06

### Fixed
- **Empty Public Board Live-Sync**: public Pinterest boards with `0` pins yet (e.g. a freshly created board) now scaffold a waiting starter canvas and `digest.json` instead of erroring, and automatically stitch `source.jpg` + extract palette as soon as the first pin is added.

## [0.2.0] - 2026-12-06

### Added
- **Live Pin Auto-Sync (`src/taste/live.ts`)**: `ensureFreshCollection()` tracks `pinSignature` and `lastCheckedAt` against `PINTASTE_TTL_SECONDS` (default `60s`), automatically pulling newly added Pinterest pins, re-stitching `source.jpg`, updating `digest.json`, preserving refined `index.html` canvases with `canvasDriftNote`, and falling back gracefully when offline.
- **Background Watcher (`src/taste/watcher.ts`) & `pintaste watch`**: polls tracked project/profile collections on an interval and emits MCP `resources/updated` notifications in `stdio` mode when `PINTASTE_POLL_SECONDS > 0`.
- **Zero-Setup MCP Ergonomics (`src/mcp/server.ts`)**: `taste_get_moodboard`, `taste_get_collection`, and `taste_check_canvas` accept an optional `slug` (auto-resolving the active project or profile collection) as well as direct Pinterest URLs/`@handles`, plus `refresh: "auto" | "force" | "cache"`.
- **1-Step Setup & URL Shorthand (`src/setup/`, `src/cli.ts`)**: added `pintaste setup` wizard with safe MCP client JSON auto-configuration (Claude Desktop, Cursor, Windsurf, Antigravity), `pintaste <pinterest-url>` shorthand, and optional `slug` on `inspect`, `open`, and `check`.

## [0.1.0] - 2026-12-06

### Added
- **Hybrid Pinterest ingestion** (`src/pinterest/`): zero-auth public profile, board, and section fetching (`__PWS_INITIAL_PROPS__` + `.rss` merge/fallback + `736x` upgrade) alongside optional Pinterest API v5 client with `Retry-After` backoff and error hints.
- **Stateless OAuth 2.1 proxy** (`src/auth/`): RFC 9728 / RFC 8414 / RFC 7591 endpoints, PKCE `S256`, AES-256-GCM purpose-bound `TokenCipher`, and `/auth` browser flow.
- **Visual Taste Engine** (`src/taste/`): numbered 4×N `sharp` contact sheet generator (`source.jpg` + `.pins/`), OKLCH perceptual color & polarity/warmth/aspect analyzer (`digest.json`), `extract-taste` canvas scaffolder & parser (`index.html` + `canvas.js`), and project/global registry (`~/.pintaste/registry.json` + `.pintaste.json`).
- **Baked-in Portable Agent Skill** (`skills/pintaste/SKILL.md` + `assets/extract-taste/`): `pintaste install-skill` for project or global `.agents/skills/pintaste/` installation.
- **Thin Taste MCP Server** (`src/mcp/`): 8 focused tools (`taste_sync_source`, `taste_list_collections`, `taste_get_collection`, `taste_get_moodboard` with base64 JPEG `ImageContent`, `taste_get_profile`, `taste_search_pins`, `taste_bind_project`, `taste_check_canvas`), `taste://` resources, and `extract-board-taste` / `apply-project-taste` prompts over `stdio` and Streamable HTTP.
- **Unified CLI** (`src/cli.ts`): `sync`, `link`, `list`, `inspect`, `open`, `measure`, `check`, `install-skill`, `auth`, and `mcp`.
- **Documentation & CI**: `README.md`, `ARCHITECTURE.md`, `CHANGELOG.md`, `AGENTS.md`, `THIRD_PARTY_NOTICES.md`, and `.github/workflows/ci.yml`.
