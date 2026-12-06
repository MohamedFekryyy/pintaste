# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Documentation
- Expanded `README.md` and `ARCHITECTURE.md` with Mermaid architecture & sequence diagrams, full 21-file module map, on-disk schemas, and security boundaries.
- Added dedicated guides under `docs/`: `CLI.md`, `MCP.md`, `TASTE_CANVAS.md`, `OAUTH_AND_HOSTING.md`, and `TROUBLESHOOTING.md`.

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
