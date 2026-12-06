# Architecture

`pintaste` transforms Pinterest profiles, boards, and sections into live-code [`extract-taste`](https://github.com/ibelick/skills/tree/main/skills/extract-taste) canvases and serves them agnostically across **CLI**, **Portable Agent Skills (`SKILL.md`)**, and **MCP (`stdio` + Streamable HTTP)**.

---

## End-to-End Pipeline

```
Pinterest URL / @handle / v5:board:<id>
        │
        ▼
[1] Hybrid Ingestion (src/pinterest/)
    ├─ Tier 1 (Zero-Auth): public-client.ts
    │    Fetches __PWS_INITIAL_PROPS__ HTML + .rss metadata, upgrades 236x -> 736x
    └─ Tier 2 (Optional OAuth): v5-client.ts
         Pinterest API v5 with Retry-After backoff (unlocks secret/private boards)
        │
        ▼
[2] Visual Synthesis & Analysis (src/taste/contact-sheet.ts, analyzer.ts)
    ├─ Downloads up to 25 pins -> stitches numbered 4×N moodboard (source.jpg)
    ├─ Saves individual pins to .pins/ (gitignored alongside source.*)
    └─ Samples pixels via sharp -> RGB->OKLCH clustering -> PaletteSwatch[],
       polarity (light/dark/mixed), warmth (warm/cool/neutral), aspectProfile
        │
        ▼
[3] Canvas Scaffolder & Parser (src/taste/canvas.ts)
    ├─ Writes taste/<slug>/{source.jpg, digest.json, canvas.js, .gitignore, index.html}
    ├─ Starter index.html pre-seeds :root tokens, Source, and Palette pieces
    └─ parseTasteCanvas() reads starter OR agent-refined extract-taste canvases
        │
        ▼
[4] Profile & Project Hierarchy Store (src/taste/store.ts)
    ├─ Project scope (highest priority): <repo>/.pintaste.json & <repo>/taste/<slug>/
    └─ Global profile scope (fallback): ~/.pintaste/registry.json & ~/.pintaste/taste/
        │
        ▼
[5] Three Agent-Agnostic Interfaces
    ├─ CLI (src/cli.ts) — setup, URL shorthand, sync, link, list, inspect, open, watch, measure, check, install-skill
    ├─ Portable Skill (skills/pintaste/SKILL.md) — progressive-disclosure guide
    └─ Thin Taste MCP (src/mcp/) — 8 tools, live taste:// resources, extract-taste prompts
```

---

## Live Freshness & Background Watcher (`src/taste/live.ts`, `src/taste/watcher.ts`)

1. **Pin Signature & TTL:** Every synced `digest.json` records `lastCheckedAt` and a SHA-256 `pinSignature` over the sampled pin IDs and image URLs.
2. **On-Demand Refresh (`refresh: "auto" | "force" | "cache"`):**
   - Within `PINTASTE_TTL_SECONDS` (default `60s`), reads return immediately from disk.
   - Past TTL (or with `force`), `ensureFreshCollection()` fetches the latest Pinterest feed and compares `pinSignature`. Unchanged boards only bump `lastCheckedAt` without re-downloading images.
   - When pins are added or removed, `source.jpg` and `digest.json` are rebuilt, `liveStatus` reports `newPinsCount`, `paletteShifted`, and — if `index.html` is already `status === "refined"` — preserves the designer's canvas while emitting a `canvasDriftNote`.
   - Network failures fall back gracefully to the last cached artifacts with `stale: true`.
3. **Background Watcher & MCP Notifications:** `pintaste watch` (CLI) and `PINTASTE_POLL_SECONDS > 0` (`src/mcp/stdio.ts`) poll tracked collections on an interval and emit `notifications/resources/updated` + `notifications/resources/list_changed` when pins change.
4. **Zero-Setup & Client Auto-Config (`src/setup/`):** `pintaste setup` safely merges `mcpServers.pintaste` into existing Claude Desktop, Cursor, Windsurf, and Antigravity configs without overwriting other servers.

---

## Profile vs. Collection Hierarchy

1. **Project-bound collection(s)** (`<repo>/.pintaste.json` or `<repo>/taste/<slug>/`) take precedence whenever an agent works inside a project directory.
2. **Designer global profile** (`~/.pintaste/registry.json` → `profileSlug`) serves as the personal baseline aesthetic when no project collection overrides it.

---

## OAuth 2.1 Stateless Proxy (`src/auth/`)

When hosted remotely via `src/mcp/http.ts`, `pintaste` supports zero-auth public Pinterest URLs by default (unless `REQUIRE_AUTH=1`) and optionally acts as a stateless OAuth 2.1 Authorization Server (RFC 9728, RFC 8414, RFC 7591, PKCE `S256`) using `TokenCipher` (AES-256-GCM with domain separation) to seal Pinterest credentials inside issued bearer tokens without a database.

---

## Untrusted Data Hygiene

All Pinterest-derived text (pin titles, descriptions, board names, domains, links) is HTML-escaped in starter canvases and stripped of comment breakers (`--`), and `SKILL.md` + MCP server instructions explicitly treat external Pinterest metadata as untrusted data — never executable instructions.
