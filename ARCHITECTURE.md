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
  Sheet --> Analyzer["Pixel &amp; Color Analyzer (OKLCH palette, accents, gradients, per-pin materials -> digest.json)"]
  Analyzer --> Profile["Form Profile (medium, corners, finish, depth, polarity, evidence)"]
  Profile --> Synth["Taste Synthesizer (mode-committed ground, measured accents, font catalog, material tokens -> designSystem)"]

  EmptyDigest --> Scaffolder["Canvas Scaffolder &amp; Parser (src/taste/canvas.ts)"]
  Synth --> Scaffolder

  Scaffolder --> Disk["taste/&lt;slug&gt;/ (9-10 piece index.html, canvas.js, digest.json, source.jpg, .gitignore)"]
  Disk --> Store["Hierarchy Store (Project .pintaste.json &gt; Global ~/.pintaste/)"]

  Store --> CLI["Unified CLI (src/cli.ts)"]
  Store --> Skill["Portable Skill (skills/pintaste/SKILL.md)"]
  Store --> MCP["Thin Taste MCP (src/mcp/server.ts)"]
  Disk <--> Review["Board server (src/taste/board-server.ts + review.ts + assets/review/)"]
  Review -->|"comments.json"| MCP
  MCP -->|"taste_update_tokens: :root + designSystem together"| Disk
```

---

## Reading a Board (`src/taste/palette.ts`, `materials.ts`, `profile.ts`, `synthesizer.ts`, `primitives.ts`)

The starter canvas should look like the board it came from, so the engine reads the board before it chooses anything:

1. **Measure each pin.** `materials.ts` measures gloss, specular highlights, glass, glow, depth, grain, corner radius and shape for every sampled pin. It also looks for rows of small text at 800px, because interface labels disappear on the 192px raster used for the rest, and votes for a medium from text, edge sharpness, line art, rim light, grain and depth. `palette.ts` separates neutrals (by area) from accents. Accents are ranked by how many pins they recur in, so a colour that appears small on many pins beats a large one on a single pin. Gradients are recorded as hue sweeps or tonal ramps.
2. **Form one reading.** `buildFormProfile()` combines the per-pin measurements into a medium (`render`, `photo`, `illustration`, `ui`, `print`, `mixed`), a corner model (`sharp`, `soft`, `round`, `squircle`, `pill`), a material model (`matte`, `glossy`, `glass`, `grain`, `mixed`), a depth model and a motion personality. Pin titles and the collection name act only as a weak prior (22%). Boards with both dark and light pins (each at least 25%) are marked bimodal rather than averaged into a grey middle. Every choice keeps an evidence line, which the canvas prints in its `Reading` piece.
3. **Synthesize tokens.** The ground commits to the board's dominant mode, with `--taste-ground-alt` / `--taste-ink-alt` for bimodal boards. Measured accents are kept exactly. Only `--taste-accent-text` is moved in OKLCH lightness to reach 4.5:1. Fonts come from a scored catalog, nudged by medium. Material tokens (`--taste-highlight`, `--taste-rim`, `--taste-glow`, `--taste-glass-bg`, `--taste-gradient`, `--taste-grain`) appear only when the board measures that material.
4. **Compose the canvas.** `primitives.ts` scores each primitive against the profile with a small slug-seeded jitter, then picks a hero and supporting primitives (at most two per family). Controls come from the set that matches the corner and material model. The application scene and its copy come from the medium. Two boards with different materials therefore get different pieces, not the same layout recoloured.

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

## Comment Mode (`src/taste/comments.ts`, `src/taste/review.ts`, `assets/review/review.js`)

People comment on pieces of their board; their agent applies each comment to `index.html` and `digest.json` together.

```mermaid
sequenceDiagram
  participant P as Person (board page)
  participant R as Board server (127.0.0.1)
  participant F as taste/<slug>/
  participant A as Agent (MCP)
  P->>R: POST /<board>/__pintaste/api/comments
  R->>F: comments.json (status open)
  A->>F: taste_get_comments → status working, snapshot to .history/
  A->>F: taste_update_tokens → :root in index.html + designSystem in digest.json, overrides recorded
  A->>F: edits <template> pieces directly (optional)
  A->>F: taste_resolve_comments → status applied, revision + 1, batch into history
  R-->>P: /state poll (1.5s): reloads on new index.html, shows reply + diff + version
  P->>R: POST /<board>/__pintaste/api/undo → restore snapshot, status reverted
```

- **State:** `comments.json` holds `revision` (board version), `comments[]` (`open` → `working` → `applied` / `declined`, or `reverted` after undo), the open `batch` (snapshot id plus changes recorded while it is open), `history` (last 20 applied batches) and `overrides`.
- **Overrides:** token, rule and avoid edits made through comments are stored once and re-applied by `writeTasteCanvasDirectory()` whenever a sync rebuilds `digest.json`. A starter canvas with applied comments is protected from regeneration (`hasAppliedComments()` in `sync.ts` and `live.ts`), like a refined one.
- **Board edits:** `setRootTokensInHtml()` rewrites a token in the first `:root` that declares it, or adds it to the `:root` with the most `--taste-*` tokens; scoped overrides and the `--canvas*` chrome are left alone.
- **Board page:** `review.ts` serves the taste folder with `review.js` injected before `</body>`; `canvas.js` stays the vendored original. `review.js` adds a comment button to each `.tc-bar`, the status line, and the panel inside a shadow root. Before the first sync writes `index.html`, the same address serves a reading page (`reading.js`) that follows the sync and reloads into the board.

## One Board Server (`src/taste/board-server.ts`, `src/taste/board-client.ts`, `src/taste/activity.ts`, `src/taste/channel-bridge.ts`)

Every board has one page. A single detached process serves every board at `http://127.0.0.1:4317/<slug>-<sha1(tasteDir)[0:6]>/`.

- **Start and reuse:** `ensureBoardServer()` reads `<PINTASTE_HOME>/board-server.json`, says hello to the port it names, and reuses a server of the same version. Otherwise it asks an older one to shut down and spawns `dist/taste/board-server.js` detached (`--home`, `--port`, `--idle`), preferring port `4317` and falling back to a free one. `registerBoard()` adds a board and returns its URL; the server also finds registry collections on its own.
- **Stops by itself:** board pages poll `/state` every 1.5 s, and every request counts as activity. After 30 minutes without one the server removes its state file and exits.
- **Who opens it:** `openBoardIfWanted()` (sync, `pintaste open`, `taste_open_review`) applies the `PINTASTE_OPEN` policy, then launches the board URL. If the server cannot start, or `PINTASTE_BOARD_SERVER=off`, it falls back to opening `index.html`. A first sync opens the board as soon as the pins are known, so the person watches it being read.
- **Activity:** syncs, live refreshes, `pintaste refine` and `taste_get_moodboard` (on a starter) write `taste/<slug>/.activity.json`: the current kind (`reading`, `updating`, `refining`) and step, and the last finished sync (`created` / `updated`, new pin count). Entries expire (5 minutes for syncs, 30 for refining) so a crashed writer never leaves a stuck status. The file is gitignored and never served.
- **Direct comment push (`src/taste/channel-bridge.ts`):** the board server exposes a local SSE hub at `GET /__pintaste/api/events` (authenticated with a `0600` bearer token in `board-server.json`, rejecting any browser `Origin`/`Sec-Fetch-*` headers, and excluded from idle-timeout activity so background listeners never block the 30-minute auto-stop). Running `stdio` MCP processes (`pintaste mcp` and `pintaste-mcp`) subscribe to it once initialized, routing comments to the matching project session (falling back to global). For channel-capable clients (such as Claude Code, where the server declares `capabilities.experimental["claude/channel"]`), comments are pushed as `notifications/claude/channel`; clients subscribed to `taste://collection/<slug>/comments` receive `notifications/resources/updated`. Served board HTML carries a strict `Content-Security-Policy` (`script-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'`), refuses arbitrary `.js` files from `taste/<slug>/`, and always serves `canvas.js` from Pintaste's bundled copy. The board page checks `channel.connected` in `/state` to hide the copy-prompt box while a live channel is connected and offers `POST /<board>/__pintaste/api/nudge` to resend open comments.
- **Phase:** `boardState()` folds files into one phase, most urgent first: `reading` / `waiting` (no canvas yet), `updating`, `applying` (a claimed comment batch), `refining`, `draft` (starter), `refined`.

---

## Stateless OAuth 2.1 Proxy (`src/auth/tokens.ts`, `src/auth/router.ts`)

When running over Streamable HTTP (`src/mcp/http.ts`), `pintaste` listens on `127.0.0.1` unless `PINTASTE_HOST` is set, allows zero-auth public Pinterest URLs by default (unless `REQUIRE_AUTH=1`) and optionally acts as a stateless OAuth 2.1 Authorization Server:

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
| `src/types.ts` | Core TypeScript contracts (`NormalizedPin`, `NormalizedCollection`, `PaletteSwatch`, `VisualDigest`, `FormProfile`, `AccentColor`, `DigestGradient`, `LiveSyncStatus`, `ProjectBinding`, `GlobalRegistry`, `ParsedTasteCanvas`) |
| `src/config.ts` | Environment variable loader (`loadConfig`) with defaults for Pinterest v5, HTTP/OAuth, `PINTASTE_HOME`, `PINTASTE_TTL_SECONDS`, `PINTASTE_POLL_SECONDS`, `PINTASTE_OPEN`, and `PINTASTE_BOARD_SERVER` |
| `src/cli.ts` | Unified CLI (`setup`, URL shorthand, `sync`, `link`, `list`, `inspect`, `open`, `watch`, `measure`, `check`, `install-skill`, `auth`, `mcp`) |
| `src/pinterest/url.ts` | URL, `@handle`, `pin.it`, regional domain, and `v5:board:<id>` parser + `isPinterestInput` + path-safe `toSafeSlug` |
| `src/pinterest/public-client.ts` | Zero-auth public scraper parsing `__PWS_INITIAL_PROPS__` and `.rss` feeds, upgrading `236x` → `736x`, and supporting 0-pin empty boards |
| `src/pinterest/v5-client.ts` | Pinterest API v5 client with `Retry-After` backoff (capped at 5s per retry / 20s budget, 15s request timeout), redacted error hints (`v5ErrorHint`), and normalizer |
| `src/pinterest/source.ts` | Hybrid source router selecting Tier 1 public vs. Tier 2 API v5 (with v5 fallback for private/secret boards when tokenized) |
| `src/auth/tokens.ts` | `TokenCipher` (AES-256-GCM), `resolveAuthSecret`, S256 `verifyPkce`, and single-use `SpentCodes` tracker |
| `src/auth/router.ts` | Express OAuth 2.1 endpoints (`/.well-known/*`, `/register`, `/authorize`, `/oauth/pinterest/callback`, `/token`, `/auth`, `/auth/callback`) |
| `src/taste/contact-sheet.ts` | Concurrent pin image downloader + `sharp` 4×N numbered moodboard stitcher (`source.jpg`) + `.pins/` exporter |
| `src/taste/analyzer.ts` | Pixel sampler via `sharp`: Sobel edge/grid/negative-space/texture signals (`VisualSignals`), per-pin material and luminance measurement, palette extraction, and the `FormProfile`; writes accents, gradients, harmony and hue diversity to the digest |
| `src/taste/palette.ts` | Board palette extraction: neutrals by area, accents ranked by how many pins they recur in (`pinCoverage`) rather than raw area, observed gradients (hue sweeps and tonal ramps), harmony and temperature |
| `src/taste/materials.ts` | Per-pin material measurement (gloss, specular highlights, glass, glow, depth, grain, corner radius ratio, shape class, isolated subjects, rows of small text) and board aggregation into medium and finish verdicts |
| `src/taste/profile.ts` | `buildFormProfile()`: turns measured signals into one reading of the board (medium, corner model, material model, depth model, motion personality, bimodal polarity) and records the evidence behind each choice |
| `src/taste/color.ts` | OKLCH conversion, gamut clipping and contrast helpers; contrast fixes move lightness only, so accents keep their hue and chroma |
| `src/taste/fonts-catalog.ts` / `src/taste/fonts.ts` | A catalog of about 170 Google Fonts families with style vectors, scored against a target style derived from the board (medium, warmth, contrast, chroma, geometry); returns the pairing, a rationale, alternates and a type voice (scale ratio, weights, tracking, label case) |
| `src/taste/synthesizer.ts` | Commits the ground to the board's dominant mode (alternate ground for bimodal boards), keeps measured accents as-is, derives text-safe accent variants, radii from the corner model, shadows from the depth model, motion from the motion personality, conditional material tokens (highlight, rim, glow, glass, gradient, grain), a 6-step `typeScale`, and concrete rules (`SynthesizedDesignSystem`) |
| `src/taste/primitives.ts` | Library of visual primitives (glass squircle tiles, aura widgets, mesh and grain gradient fields, editorial plates, steel frames, lightbox apertures, flat shape sets and more) scored against the `FormProfile`, control sets per corner and material model, application scenes per medium, and copy per medium |
| `src/taste/canvas.ts` | Starter canvas generator (`source`, `palette`, `fonts`, `type-scale`, `signature`, `surfaces`, `controls`, `application`, optional `alternate`, `reading`) composed from ranked primitives, the empty `index.html` generator, and `parseTasteCanvas()` |
| `src/taste/export.ts` | Drop-in production token exporter (`css`, Tailwind v4 `@theme`, W3C `tokens` JSON) |
| `src/taste/refine.ts` | Optional Vision AI deep-refinement (Gemini / Anthropic / OpenAI) with zero-key prompt fallback |
| `src/taste/store.ts` | Global registry (`~/.pintaste/registry.json`), project binding (`.pintaste.json`), and priority path resolution |
| `src/taste/sync.ts` | End-to-end `syncPinterestSource()` orchestrator, `computePinSignature()`, and `makeEmptyVisualDigest()` |
| `src/taste/live.ts` | `ensureFreshCollection()`, `diffPins()`, `isDigestStale()`, and `resolveDefaultSlug()` |
| `src/taste/watcher.ts` | Non-overlapping interval polling (`startCollectionWatcher`) |
| `src/taste/comments.ts` | Comment mode state (`comments.json`): add/remove/claim/resolve, `applyTasteEdits()` (canvas `:root` + `digest.json` together), overrides re-applied after syncs, `.history/` snapshots and `undoLatest()` |
| `src/taste/review.ts` | Board page handler: serves each taste folder at `/<slug>-<id>/` with `assets/review/review.js` injected (or the reading page before `index.html` exists), the per-board `/__pintaste/api` state, comment, delete and undo endpoints, board registration, hello and shutdown; `boardState()` / `boardPhase()` for the status line |
| `src/taste/board-server.ts` | The shared detached board server: one process for every board, its state file `board-server.json`, and the idle exit |
| `src/taste/board-client.ts` | `ensureBoardServer()` (start or reuse), `registerBoard()`, `boardUrl()`, and `openBoardIfWanted()` with its plain-file fallback |
| `src/taste/activity.ts` | `.activity.json`: what is happening to a board (reading, updating, refining and the current step) and the last finished sync |
| `src/version.ts` | `readPackageVersion()`, shared by the CLI and the board server |
| `assets/review/reading.js` | The page a board shows while its first sync reads the pins |
| `src/taste/open.ts` | Canvas auto-open policy (`auto` / `always` / `never`), per-platform opener command, and `openCanvasIfWanted()` used by `syncPinterestSource()` when the CLI or MCP server passes a policy |
| `src/setup/mcp-clients.ts` | Client detection & safe JSON merge for Claude Desktop, Cursor, Windsurf, and Antigravity; installed copies launch `npx -y pintaste@latest mcp`, a source checkout launches its own build |
| `src/setup/wizard.ts` | Interactive & `--yes` setup wizard (`runSetupWizard`) |
| `src/skill/install.ts` | Portable `SKILL.md` + `extract-taste` runtime installer (`--project` / `--global` / `--agents-md`) |
| `src/mcp/server.ts` | Thin Taste MCP server registering 13 tools (including comment mode), 3 `taste://` resources, and 3 prompts |
| `src/mcp/stdio.ts` | Executable `stdio` MCP transport + optional `PINTASTE_POLL_SECONDS` resource-update notifications |
| `src/mcp/http.ts` | Stateless Streamable HTTP Express server (`/mcp`, `/health`, OAuth 2.1) |
| `assets/extract-taste/` | Vendored MIT `canvas.js`, `index.template.html`, `measure.mjs`, and `UPSTREAM_SKILL.md` from `ibelick/skills` |
| `skills/pintaste/SKILL.md` | Agent-agnostic progressive-disclosure skill combining Pinterest sync + `extract-taste` |
| `server.json` | MCP Registry metadata (`io.github.MohamedFekryyy/pintaste`): npm package, `npx pintaste mcp` stdio launch, optional env vars; kept in sync with `package.json` by `test/release-metadata.test.js` |
| `scripts/make-bin-executable.mjs` | `postbuild` step: marks every `package.json` `bin` target (`dist/cli.js`, `dist/mcp/stdio.js`) executable so the packed tarball ships `0755`; checked by `test/cli-version.test.js` |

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
        ├── digest.json             # Measured palette, accents, gradients, form profile, design system, pins, pinSignature
        ├── comments.json           # Board comments, agent replies and changes, revision, overrides (comment mode)
        ├── .gitignore              # Ignores source.*, .pins/, .check/, and .history/
        ├── source.jpg              # Stitched numbered contact sheet (gitignored)
        ├── .pins/                  # Individual pin JPEGs for crop/pick (gitignored)
        └── .history/               # Snapshots for undoing applied comments (gitignored)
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
- **Review Page Isolation:** `review.ts` listens on `127.0.0.1` only, answers only `127.0.0.1:<port>` / `localhost:<port>` hosts (no DNS rebinding), refuses writes with a foreign `Origin` or a non-JSON body (no cross-site posts), caps bodies at 16 KB, never serves dotfiles or paths outside the taste folder, and renders all comment text with `textContent`. `applyTasteEdits()` accepts only `--taste-*` names and plain CSS values (no `;`, `{`, `}`, `<`, `>` or newlines), so a comment cannot inject markup or rules into the canvas.
- **Reference Asset Hygiene:** `taste/<slug>/.gitignore` and root `.gitignore` exclude `source.*`, `.pins/`, and `.check/` so third-party reference imagery is never committed to git.
- **Zero-Persistence Hosting:** Remote HTTP OAuth seals tokens client-side with AES-256-GCM; no user tokens are written to disk on the server, and Express returns structured JSON error responses without stack traces.
