# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-06

### Added
- **Hybrid Pinterest ingestion** (`src/pinterest/`): zero-auth public profile, board, and section fetching (`__PWS_INITIAL_PROPS__` + `.rss` merge/fallback + `736x` upgrade) alongside optional Pinterest API v5 client with `Retry-After` backoff and error hints.
- **Stateless OAuth 2.1 proxy** (`src/auth/`): RFC 9728 / RFC 8414 / RFC 7591 endpoints, PKCE `S256`, AES-256-GCM purpose-bound `TokenCipher`, and `/auth` browser flow.
- **Visual Taste Engine** (`src/taste/`): numbered 4×N `sharp` contact sheet generator (`source.jpg` + `.pins/`), OKLCH perceptual color & polarity/warmth/aspect analyzer (`digest.json`), `extract-taste` canvas scaffolder & parser (`index.html` + `canvas.js`), and project/global registry (`~/.pintaste/registry.json` + `.pintaste.json`).
- **Baked-in Portable Agent Skill** (`skills/pintaste/SKILL.md` + `assets/extract-taste/`): `pintaste install-skill` for project or global `.agents/skills/pintaste/` installation.
- **Thin Taste MCP Server** (`src/mcp/`): 8 focused tools (`taste_sync_source`, `taste_list_collections`, `taste_get_collection`, `taste_get_moodboard` with base64 JPEG `ImageContent`, `taste_get_profile`, `taste_search_pins`, `taste_bind_project`, `taste_check_canvas`), `taste://` resources, and `extract-board-taste` / `apply-project-taste` prompts over `stdio` and Streamable HTTP.
- **Unified CLI** (`src/cli.ts`): `sync`, `link`, `list`, `inspect`, `open`, `measure`, `check`, `install-skill`, `auth`, and `mcp`.
- **Documentation & CI**: `README.md`, `ARCHITECTURE.md`, `CHANGELOG.md`, `AGENTS.md`, `THIRD_PARTY_NOTICES.md`, and `.github/workflows/ci.yml`.
