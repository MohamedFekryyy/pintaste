# Taste Canvas & `extract-taste` Guide

`pintaste` follows [`ibelick/skills/extract-taste`](https://github.com/ibelick/skills/tree/main/skills/extract-taste): **examples of taste in real code, not vague adjectives about it**.

---

## Directory Anatomy (`taste/<slug>/`)

| File | Committed? | Purpose |
| --- | --- | --- |
| `index.html` | Yes | Self-contained canvas: `:root` CSS custom properties, `TASTE` header comment, and `<template>` pieces |
| `canvas.js` | Yes | Interactive pan/zoom/`?solo=<id>` Shadow DOM canvas viewer (vendored MIT) |
| `digest.json` | Yes | Measured OKLCH & hex swatches, polarity, warmth, aspect profile, pin metadata, `pinSignature`, `lastCheckedAt` |
| `comments.json` | Yes | Comments left on the board page (`pintaste open`), the agent's replies and changes, the board version, and token/rule overrides that later syncs keep |
| `.gitignore` | Yes | Excludes `source.*`, `.pins/`, `.check/`, and `.history/` so reference imagery and snapshots stay local |
| `source.jpg` | No | Stitched 4×N numbered moodboard (`01`..`25`) used for visual inspection |
| `.pins/` | No | High-res individual pins (`01-<id>.jpg`) for `pintaste measure crop/pick` |
| `.check/` | No | Solo renders created by MCP `taste_check_canvas` |
| `.history/` | No | Snapshots of `index.html` + `digest.json` taken before the agent applies comments, used by **Undo** (last 20 kept) |

---

## Starter vs. Refined Canvas Lifecycle

`parseTasteCanvas()` (`src/taste/canvas.ts`) inspects `taste/<slug>/index.html` and classifies it as:
- **`starter`**: Created automatically by `pintaste sync` or `pintaste link`. Contains `Status: starter`, a `Reading:` line (the board's medium, corners, finish and mode), WCAG-contrasted `:root` tokens, a scored Google Fonts pairing, and **9–10 live pieces**: `source`, `palette` (neutrals, accents ranked by pin recurrence, observed gradients), `fonts` (with rationale and alternates), `type-scale`, `signature`, `surfaces` (shown as `Materials`), `controls`, `application`, `alternate` (bimodal boards only) and `reading` (the evidence behind each choice). Signature, Materials and Controls are composed from primitives ranked against the board's form profile, and the Application scene follows its medium. A board with 0 pins gets a waiting placeholder instead. On live re-syncs, starter canvases update automatically.
- **`refined`**: Once a designer or agent removes `Status: starter` (manually or via `pintaste refine`) on a canvas containing `<template>` pieces, `pintaste` marks it `refined`.
  - **Refined canvas protection:** Adding pins on Pinterest updates `source.jpg` and `digest.json` **without overwriting your refined `index.html`** (unless `--force` is passed). Instead, `liveStatus.canvasDriftNote` alerts the agent that new pins arrived or the palette shifted.

---

## Refining a Starter Canvas Step-by-Step

1. **Inspect the moodboard & measure details:**
   - Open `taste/<slug>/source.jpg` (or call MCP `taste_get_moodboard`).
   - Optionally zoom/sample individual pins in `.pins/`:
     ```bash
     pintaste measure image taste/<slug>/.pins/01-*.jpg /tmp/m
     pintaste measure crop taste/<slug>/.pins/01-*.jpg 80,120,300,180 /tmp/crop.png
     pintaste measure pick taste/<slug>/.pins/01-*.jpg 50,50 180,90
     ```
2. **Keep the role-named `:root` variables and correct them by eye:**
   - Core: `--taste-ground`, `--taste-surface`, `--taste-ink`, `--taste-ink-soft`, `--taste-line`, `--taste-accent`, `--taste-accent-text`, `--taste-display`, `--taste-sans`, `--taste-mono`, `--taste-radius`, `--taste-radius-panel`, `--taste-ease`.
   - Board-specific tokens: the starter adds these only when the board measured them, so keep them when they fit and delete them when they don't. They include `--taste-accent-2..5`, `--taste-ground-alt` / `--taste-ink-alt`, `--taste-radius-icon`, `--taste-stroke`, `--taste-shadow`, `--taste-highlight`, `--taste-rim`, `--taste-glow`, `--taste-glass-bg`, `--taste-gradient` and `--taste-grain`.
   - The starter's fonts come from a scored catalog. Check them against the letterforms in the pins, and swap to one of the listed alternates (or a better open-licence match) when they read wrong.
3. **Update the `TASTE` header comment** (remove `Status: starter`):
   - `Feels:` one plain-English line describing the moodboard's aesthetic character.
   - `Rules:` 3–6 one-line rules (`<= 130` chars), each with a concrete number (weights, tracking, shares/ratios like `≈ 45% width`, radii, transition durations).
   - `Swaps:` any open-licence font substitutions for licensed faces.
   - `Avoid:` explicit anti-patterns that break the board's look.
4. **Build 6–14 `<template id="..." data-name="..." data-w="...">` pieces:**
   - Keep `Source` (the only place `source.jpg` appears) and `Palette`.
   - Add `Fonts`, `Type scale`, `Signature` (up to `960px` wide), 3–6 medium-native element/mark pieces (real `:hover`/`:active`/`:focus-visible` states and `@media (prefers-reduced-motion)` for UI; shapes/texture/lettering for print/editorial), and one `Application` piece (`<= 640px`).
5. **Check & preview:**
   ```bash
   pintaste check <slug>
   pintaste open <slug>
   ```

---

## Commenting on the Board

Instead of explaining a change in chat, people can point at it:

1. `pintaste open [slug]` serves the canvas on `http://127.0.0.1:4317/<slug>-<id>/` with a comment button next to every piece's label, a comments panel on the right (comment on a piece, or on the whole board), and a status line that says what is happening to the board.
2. Their agent applies the comments (MCP prompt `apply-board-comments`). Token, rule and avoid changes go through `taste_update_tokens`, which rewrites the `:root` token in `index.html` and `designSystem` in `digest.json` together, so the board and the JSON never drift. Piece craft is edited in the `<template>` directly.
3. The page reloads with the new board. Each applied comment shows the agent's one-line reply, the before/after of every token (with swatches), and the version it was saved as. **Undo** restores the board and digest from before the latest applied batch.

Comment edits are kept as overrides in `comments.json`. When new pins rebuild `digest.json`, the overrides are re-applied, and a starter canvas with applied comments is protected from regeneration like a refined one.

---

## Profile vs. Collection Precedence

When any agent asks for taste without naming a specific board, `resolveDefaultSlug()` and `resolveCollectionPaths()` resolve in this order:
1. **Project binding** in `<repo>/.pintaste.json` (`projectCollections[0]`)
2. **Project local folder** `<repo>/taste/<slug>/`
3. **Global baseline profile** (`~/.pintaste/registry.json` → `profileSlug`)
4. **Global synced collections** (`~/.pintaste/taste/<slug>/`)

---

## Generated Textures & Material Assets

When `pintaste` runs inside an AI agent that has image-generation capabilities (such as a built-in image generator tool or subagent), the agent is explicitly encouraged to synthesize **original** textures and visuals whenever CSS/SVG alone cannot capture the board's tactile materiality:
- Surface textures: raw concrete, lime plaster, fine paper grain, linen, brushed metal, stone, or wood.
- Atmospheric backdrops or original editorial/product visuals matching the collection's `:root` hex/OKLCH palette, polarity, warmth, and lighting rules.
- Keep `source.*` and `.pins/` strictly reference-only (never crop or ship third-party Pinterest photos); save newly generated textures in `taste/<slug>/generated/` for canvas studies or `public/assets/taste/` for application builds.
