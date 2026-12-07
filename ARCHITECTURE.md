# Architecture

`pintaste` transforms Pinterest profiles, boards, and sections into live-code [`extract-taste`](https://github.com/ibelick/skills/tree/main/skills/extract-taste) canvases and serves them agnostically across **CLI**, **Portable Agent Skills (`SKILL.md`)**, and **MCP (`stdio` + Streamable HTTP)**.

---

## System Pipeline

```mermaid
flowchart TD
  Input["Pinterest URL / @handle / v5:board:&lt;id&gt;"] --> UrlParser["URL &amp; Target Parser (src/pinterest/url.ts)"]
  UrlParser --> SourceRouter["Source Router (src/pinterest/source.ts)"]

  SourceRouter -->|"Tier 1: Zero-Auth Public"| PublicClient["Public Client (HTML __PWS_INITIAL_PROPS__ + .rss)"]
  SourceRouter -->|"Tier 2: Token / v5:board:"| V5Client["API v5 Client (Bearer + Retry-After backoff)"]

  PublicClient --> Collection["NormalizedCollection"]
  V5Client --> Collection

  Collection -->|"0 pins"| EmptyDigest["Empty Waiting Digest (pinSignature: 'empty')"]
  Collection -->|"1..25 pins"| Sheet["Contact Sheet Stitcher (sharp 4xN -> source.jpg + .pins/)"]
  Sheet --> Analyzer["Pixel &amp; Color Analyzer (OKLCH + Sobel edges/grid/texture -> digest.json)"]
  Analyzer --> Synth["Taste Synthesizer (WCAG contrast, Google Fonts, geometry -> designSystem)"]

  EmptyDigest --> Scaffolder["Canvas Scaffolder &amp; Parser (src/taste/canvas.ts)"]
  Synth --> Scaffolder

  Scaffolder --> Disk["taste/&lt;slug&gt;/ (8-piece index.html, canvas.js, digest.json, source.jpg, .gitignore)"]
  Disk --> Store["Hierarchy Store (Project .pintaste.json &gt; Global ~/.pintaste/)"]

  Store --> CLI["Unified CLI (src/cli.ts)"]
  Store --> Skill["Portable Skill (skills/pintaste/SKILL.md)"]
  Store --> MCP["Thin Taste MCP (src/mcp/server.ts)"]
```

---

## Live Pin Auto-Sync Lifecycle (`src/taste/live.ts`, `src/taste/watcher.ts`)

Every synced `digest.json` stores `lastCheckedAt` and a SHA-256 `pinSignature` over the sampled pin IDs and image URLs. Reads through `ensureFreshCollection()` follow four deterministic paths:

```mermaid
sequenceDiagram
  participant Agent as Agent / CLI / MCP
  participant Live as ensureFreshCollection()
  participant Disk as Local Cache (taste/&lt;slug&gt;)
  participant Pin as Pinterest Source

  Agent->>Live: Read slug / URL / default (refresh = auto | force | cache)
  alt Unsynced Pinterest URL
    Live->>Pin: Fetch collection + download pins
    Pin-->>Live: Pins + images
    Live->>Disk: Write source.jpg, digest.json, starter index.html
    Live-->>Agent: Return fresh taste + liveStatus (changed: true)
  else Cached + within PINTASTE_TTL_SECONDS (or refresh = cache)
    Live->>Disk: Load digest.json + index.html
    Live-->>Agent: Instant return (&lt;10ms, checked: false)
  else Past TTL (or refresh = force)
    Live->>Pin: Fetch latest feed metadata
    alt Fetch fails (offline / rate-limit)
      Live->>Disk: Fallback to last cache
      Live-->>Agent: Return cached taste + liveStatus (stale: true)
    else pinSignature unchanged
      Live->>Disk: Bump lastCheckedAt only (skip image downloads)
      Live-->>Agent: Return taste + liveStatus (checked: true, changed: false)
    else pinSignature changed (pins added/removed)
      Live->>Disk: Re-stitch source.jpg + rebuild digest.json
      Note over Disk: Refined index.html is preserved; starter index.html refreshes
      Live-->>Agent: Return updated taste + newPins + canvasDriftNote
    end
  end
```

When `pintaste watch` runs in the terminal or `PINTASTE_POLL_SECONDS > 0` is configured for `pintaste-mcp`, `startCollectionWatcher()` runs `ensureFreshCollection(..., { refresh: "force" })` on an interval without overlapping ticks. In `stdio` MCP mode, detected changes emit `notifications/resources/updated` (for `digest` and `canvas`) and `notifications/resources/list_changed`.

---

## Stateless OAuth 2.1 Proxy (`src/auth/tokens.ts`, `src/auth/router.ts`)

When running over Streamable HTTP (`src/mcp/http.ts`), `pintaste` allows zero-auth public Pinterest URLs by default (unless `REQUIRE_AUTH=1`) and optionally acts as a stateless OAuth 2.1 Authorization Server:

```mermaid
sequenceDiagram
  participant Client as Remote MCP Client
  participant Server as pintaste HTTP (/mcp, /auth)
  participant Pinterest as Pinterest OAuth &amp; API v5

  Client->>Server: POST /mcp (unauthenticated when REQUIRE_AUTH=1)
  Server-->>Client: 401 + WWW-Authenticate (RFC 9728 resource metadata)
  Client->>Server: POST /register (RFC 7591 stateless DCR)
  Server-->>Client: Sealed client_id (AES-256-GCM)
  Client->>Server: GET /authorize (PKCE S256)
  Server->>Pinterest: Redirect to pinterest.com/oauth/
  Pinterest-->>Server: GET /oauth/pinterest/callback?code=...
  Server->>Pinterest: POST /v5/oauth/token
  Pinterest-->>Server: Pinterest access_token + refresh_token
  Server-->>Client: Redirect with single-use sealed auth code
  Client->>Server: POST /token (code + code_verifier)
  Server-->>Client: Sealed Bearer token (AES-256-GCM, purpose='access')
```

Tokens are encrypted using `TokenCipher` (AES-256-GCM with domain-separated AAD for `client`, `code`, `access`, `refresh`, and `state`), avoiding any server-side session database. Set `MCP_AUTH_SECRET` in production so tokens survive restarts.

---

## Module Map

| Path | Responsibility |
| --- | --- |
| `src/types.ts` | Core TypeScript contracts (`NormalizedPin`, `NormalizedCollection`, `PaletteSwatch`, `VisualDigest`, `LiveSyncStatus`, `ProjectBinding`, `GlobalRegistry`, `ParsedTasteCanvas`) |
| `src/config.ts` | Environment variable loader (`loadConfig`) with defaults for Pinterest v5, HTTP/OAuth, `PINTASTE_HOME`, `PINTASTE_TTL_SECONDS`, `PINTASTE_POLL_SECONDS`, and `PINTASTE_OPEN` |
| `src/cli.ts` | Unified CLI (`setup`, URL shorthand, `sync`, `link`, `list`, `inspect`, `open`, `watch`, `measure`, `check`, `install-skill`, `auth`, `mcp`) |
| `src/pinterest/url.ts` | URL, `@handle`, `pin.it`, regional domain, and `v5:board:<id>` parser + `isPinterestInput` + path-safe `toSafeSlug` |
| `src/pinterest/public-client.ts` | Zero-auth public scraper parsing `__PWS_INITIAL_PROPS__` and `.rss` feeds, upgrading `236x` → `736x`, and supporting 0-pin empty boards |
| `src/pinterest/v5-client.ts` | Pinterest API v5 client with `Retry-After` backoff (capped at 5s per retry / 20s budget, 15s request timeout), redacted error hints (`v5ErrorHint`), and normalizer |
| `src/pinterest/source.ts` | Hybrid source router selecting Tier 1 public vs. Tier 2 API v5 (with v5 fallback for private/secret boards when tokenized) |
| `src/auth/tokens.ts` | `TokenCipher` (AES-256-GCM), `resolveAuthSecret`, S256 `verifyPkce`, and single-use `SpentCodes` tracker |
| `src/auth/router.ts` | Express OAuth 2.1 endpoints (`/.well-known/*`, `/register`, `/authorize`, `/oauth/pinterest/callback`, `/token`, `/auth`, `/auth/callback`) |
| `src/taste/contact-sheet.ts` | Concurrent pin image downloader + `sharp` 4×N numbered moodboard stitcher (`source.jpg`) + `.pins/` exporter |
| `src/taste/analyzer.ts` | Pixel sampler via `sharp`, sRGB → OKLCH clustering, Sobel edge/grid/negative-space/texture signals (`VisualSignals`), polarity/warmth/aspect extraction |
| `src/taste/synthesizer.ts` | WCAG-contrasted surface/ink solver, Google Fonts pairing, geometry/motion tokens, 6-step `typeScale`, concrete rules & archetype (`SynthesizedDesignSystem`) |
| `src/taste/canvas.ts` | Full 8-piece (`source`, `palette`, `fonts`, `type-scale`, `signature`, `surfaces`, `controls`, `application`) & empty `index.html` generator + `parseTasteCanvas()` |
| `src/taste/export.ts` | Drop-in production token exporter (`css`, Tailwind v4 `@theme`, W3C `tokens` JSON) |
| `src/taste/refine.ts` | Optional Vision AI deep-refinement (Gemini / Anthropic / OpenAI) with zero-key prompt fallback |
| `src/taste/store.ts` | Global registry (`~/.pintaste/registry.json`), project binding (`.pintaste.json`), and priority path resolution |
| `src/taste/sync.ts` | End-to-end `syncPinterestSource()` orchestrator, `computePinSignature()`, and `makeEmptyVisualDigest()` |
| `src/taste/live.ts` | `ensureFreshCollection()`, `diffPins()`, `isDigestStale()`, and `resolveDefaultSlug()` |
| `src/taste/watcher.ts` | Non-overlapping interval polling (`startCollectionWatcher`) |
| `src/taste/open.ts` | Canvas auto-open policy (`auto` / `always` / `never`), per-platform opener command, and `openCanvasIfWanted()` used by `syncPinterestSource()` when the CLI or MCP server passes a policy |
| `src/setup/mcp-clients.ts` | Client detection & safe JSON merge for Claude Desktop, Cursor, Windsurf, and Antigravity |
| `src/setup/wizard.ts` | Interactive & `--yes` setup wizard (`runSetupWizard`) |
| `src/skill/install.ts` | Portable `SKILL.md` + `extract-taste` runtime installer (`--project` / `--global` / `--agents-md`) |
| `src/mcp/server.ts` | Thin Taste MCP server registering 9 tools, 3 `taste://` resources, and 2 prompts |
| `src/mcp/stdio.ts` | Executable `stdio` MCP transport + optional `PINTASTE_POLL_SECONDS` resource-update notifications |
| `src/mcp/http.ts` | Stateless Streamable HTTP Express server (`/mcp`, `/health`, OAuth 2.1) |
| `assets/extract-taste/` | Vendored MIT `canvas.js`, `index.template.html`, `measure.mjs`, and `UPSTREAM_SKILL.md` from `ibelick/skills` |
| `skills/pintaste/SKILL.md` | Agent-agnostic progressive-disclosure skill combining Pinterest sync + `extract-taste` |
| `server.json` | MCP Registry metadata (`io.github.MohamedFekryyy/pintaste`): npm package, `npx pintaste mcp` stdio launch, optional env vars; kept in sync with `package.json` by `test/release-metadata.test.js` |

---

## On-Disk Layout & Resolution Priority

### Project Directory (`<repo>/`)
```text
<repo>/
├── .pintaste.json                  # Project-level collection binding(s)
├── .agents/skills/pintaste/        # Optional project-local installed SKILL.md
└── taste/
    └── <slug>/
        ├── index.html              # Live-code extract-taste canvas (:root + rules + pieces)
        ├── canvas.js               # Interactive pan/zoom/solo canvas runtime
        ├── digest.json             # Measured OKLCH palette, polarity, warmth, pins, pinSignature
        ├── .gitignore              # Ignores source.*, .pins/, and .check/
        ├── source.jpg              # Stitched numbered contact sheet (gitignored)
        └── .pins/                  # Individual pin JPEGs for crop/pick (gitignored)
```

### Global Home (`~/.pintaste/`, override via `PINTASTE_HOME`)
```text
~/.pintaste/
├── registry.json                   # Global index + baseline profileSlug
└── taste/
    └── <slug>/                     # Globally synced profiles & boards
```

**Precedence order (`resolveCollectionPaths` & `resolveDefaultSlug`):**
1. Project `.pintaste.json` bindings (`projectCollections[0]`)
2. Local `<repo>/taste/<slug>/`
3. Direct `<cwd>/<slug>/` (when `--out` is used)
4. Global `~/.pintaste/registry.json` (`profileSlug` fallback when `slug` is omitted)
5. Global `~/.pintaste/taste/<slug>/`

---

## Security & Trust Boundaries

- **Path Traversal & Slug Confinement:** Collection/board/section names pass through `toSafeSlug()` (max 80 chars, `[a-z0-9-]+`), `resolveCollectionPaths()` enforces `isSafeCollectionSlug()` and root containment (`<project>/taste/`, `PINTASTE_HOME/taste/`), and image downloads in `contact-sheet.ts` restrict real-network fetches to HTTPS `pinterest.com`/`pinimg.com` hosts.
- **Untrusted Data Isolation:** Pinterest titles, descriptions, links, and domains are HTML-escaped in starter canvases (including inside comments and CSS exports), stripped of `--`, and explicitly marked as untrusted data in both `SKILL.md` and MCP server instructions.
- **Concurrency & Atomic Storage:** `store.ts` and `canvas.ts` use directory locks and atomic temp-file renames when updating `registry.json`, `.pintaste.json`, and `digest.json`.
- **Reference Asset Hygiene:** `taste/<slug>/.gitignore` and root `.gitignore` exclude `source.*`, `.pins/`, and `.check/` so third-party reference imagery is never committed to git.
- **Zero-Persistence Hosting:** Remote HTTP OAuth seals tokens client-side with AES-256-GCM; no user tokens are written to disk on the server, and Express returns structured JSON error responses without stack traces.
