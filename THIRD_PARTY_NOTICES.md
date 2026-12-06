# Third-Party Notices

This project incorporates and adapts code and design patterns from the following MIT-licensed open-source projects:

## 1. ibelick/skills — `extract-taste`
- Repository: https://github.com/ibelick/skills
- Copyright (c) 2026 Julien Thibeaut
- License: MIT
- Included files under `assets/extract-taste/`:
  - `canvas.js` (from `skills/extract-taste/canvas/canvas.js`)
  - `index.template.html` (from `skills/extract-taste/canvas/index.html`)
  - `measure.mjs` (from `skills/extract-taste/measure.mjs`)
  - `UPSTREAM_SKILL.md` (from `skills/extract-taste/SKILL.md`)

## 2. aymandakirgh/pinterest-mcp
- Repository: https://github.com/aymandakirgh/pinterest-mcp
- License: MIT
- Architectural inspiration and adapted patterns:
  - Stateless OAuth 2.1 proxy with AES-256-GCM sealed tokens (`src/auth/tokens.ts`, `src/auth/router.ts`)
  - Pinterest API v5 client retry/error-shaping patterns (`src/pinterest/v5-client.ts`)
