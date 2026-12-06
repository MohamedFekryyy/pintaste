# pintaste

**Agent-agnostic designer taste extraction and delivery from Pinterest profiles and collections.**

Turn any Pinterest profile, board, or section into a live-code [`extract-taste`](https://github.com/ibelick/skills/tree/main/skills/extract-taste) canvas (`taste/<slug>/index.html` + numbered contact sheet `source.jpg` + OKLCH `digest.json`) that **any coding or design agent** can consume via **CLI**, **Portable Agent Skill (`SKILL.md`)**, or **thin Taste MCP server** (`stdio` + stateless Streamable HTTP with OAuth 2.1).

## Why `pintaste`?

- **Zero-auth public onboarding:** Paste any public Pinterest profile, board, or section URL — no Pinterest Business account, Developer App, or OAuth review required.
- **Visual, not just metadata:** Stitches sampled pins into a numbered 4×N contact sheet (`source.jpg`), measures perceptual OKLCH/hex palette shares, polarity, warmth, and aspect profile, and scaffolds an interactive `extract-taste` canvas (`index.html` + `canvas.js`).
- **Profile vs. Collection hierarchy:** Set a designer's **profile** as baseline personal taste (`~/.pintaste/`), and bind **collections** directly to project repositories (`.pintaste.json` + `taste/<slug>/`).
- **Works with any agent:**
  - **Terminal / coding agents** (Claude Code, Codex, Cursor, Antigravity, Gemini CLI, OpenCode): zero schema bloat via CLI + portable `.agents/skills/pintaste/SKILL.md`.
  - **Chat / GUI / cloud agents** (Claude Desktop, remote MCP clients): 8 focused Taste MCP tools, `taste://` resources, `extract-taste` prompts, and native MCP `image` moodboard blocks.
- **Optional Pinterest API v5 OAuth 2.1:** Unlock secret/private boards with `PINTEREST_ACCESS_TOKEN` or the built-in stateless OAuth 2.1 proxy (`/authorize`, `/token`, `/register`).

---

## Quickstart

```bash
npm install
npm run build
```

### 1. Sync a Pinterest board (zero auth)

```bash
node dist/cli.js sync https://www.pinterest.com/<username>/<board>/
# Or bind directly to the current project repo:
node dist/cli.js link https://www.pinterest.com/<username>/<board>/
```

This creates:
- `taste/<slug>/source.jpg` — numbered (`01`..`16`) visual moodboard contact sheet (gitignored)
- `taste/<slug>/.pins/` — high-res individual pins for crop/color picking (gitignored)
- `taste/<slug>/digest.json` — OKLCH & hex palette shares, polarity, warmth, aspect profile, pin index
- `taste/<slug>/index.html` & `canvas.js` — interactive `extract-taste` starter canvas

### 2. Install the portable Agent Skill

```bash
# Project-local (.agents/skills/pintaste/SKILL.md) + AGENTS.md pointer
node dist/cli.js install-skill --project --agents-md

# Or global (~/.agents/skills/pintaste/SKILL.md)
node dist/cli.js install-skill --global
```

### 3. Open & inspect

```bash
node dist/cli.js open <slug>
node dist/cli.js inspect <slug>
node dist/cli.js check <slug>
```

---

## CLI Reference

| Command | Purpose |
| --- | --- |
| `pintaste sync <url-or-@handle>` | Sync a public profile, board, section, or `v5:board:<id>` |
| `pintaste link <url-or-slug>` | Bind a collection to the current project (`.pintaste.json`) |
| `pintaste list` | List project-bound and globally synced collections |
| `pintaste inspect <slug>` | Print parsed `:root` tokens, rules, palette, and canvas pieces |
| `pintaste open <slug>` | Open `taste/<slug>/index.html` in the browser |
| `pintaste measure <cmd> ...` | Run bundled `extract-taste/measure.mjs` (`site`, `image`, `crop`, `pick`, `check`) |
| `pintaste check <slug-or-path>` | Validate `taste/<slug>/index.html` against `extract-taste` rules |
| `pintaste install-skill` | Install `SKILL.md` + `extract-taste` assets into `.agents/skills/pintaste/` |
| `pintaste auth` | Configure or launch optional Pinterest API v5 OAuth login |
| `pintaste mcp [--http]` | Run the Taste MCP server over `stdio` or Streamable HTTP |

---

## MCP Setup

### Stdio (Claude Desktop / Claude Code / Cursor)

```json
{
  "mcpServers": {
    "pintaste": {
      "command": "node",
      "args": ["/absolute/path/to/dist/mcp/stdio.js"]
    }
  }
}
```

### Streamable HTTP (with optional OAuth 2.1)

```bash
npm run start:http
# MCP endpoint: POST http://localhost:3000/mcp
# OAuth login:  GET  http://localhost:3000/auth
```

### MCP Surface (8 Tools + Resources + Prompts)

- **Tools:** `taste_sync_source`, `taste_list_collections`, `taste_get_collection`, `taste_get_moodboard` (returns base64 JPEG `ImageContent`), `taste_get_profile`, `taste_search_pins`, `taste_bind_project`, `taste_check_canvas`
- **Resources:** `taste://collections`, `taste://collection/{slug}/canvas`, `taste://collection/{slug}/digest`
- **Prompts:** `extract-board-taste`, `apply-project-taste`

---

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md) — End-to-end pipeline, profile/project hierarchy, OAuth 2.1, and security model
- [CHANGELOG.md](CHANGELOG.md) — Version history and release notes
- [AGENTS.md](AGENTS.md) — Contributor & agent maintenance checklist
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) — Attributions for vendored and adapted MIT components

## Credits

- [`ibelick/skills` (`extract-taste`)](https://github.com/ibelick/skills/tree/main/skills/extract-taste) by Julien Thibeaut (MIT) — `canvas.js`, `measure.mjs`, and the live-code taste extraction methodology.
- [`aymandakirgh/pinterest-mcp`](https://github.com/aymandakirgh/pinterest-mcp) (MIT) — stateless OAuth 2.1 proxy and Pinterest API v5 retry/error-shaping patterns.

## License

[MIT](LICENSE)
