# Agent & Contributor Guidelines

1. **Verify before every commit:**
   ```bash
   npm run typecheck && npm run build && npm test
   ```
2. **Keep documentation in sync:** Whenever you add, rename, or modify CLI commands (`src/cli.ts`), MCP tools/resources/prompts (`src/mcp/server.ts`), environment variables (`src/config.ts`), or the taste pipeline (`src/taste/`), update all relevant docs in the same commit:
   - `README.md`
   - `ARCHITECTURE.md`
   - `docs/*.md` (`CLI.md`, `MCP.md`, `TASTE_CANVAS.md`, `OAUTH_AND_HOSTING.md`, `TROUBLESHOOTING.md`)
   - `CHANGELOG.md`
   - `skills/pintaste/SKILL.md`
   - `.env.example` (for new env vars)
3. **Never commit secrets or downloaded reference assets:** Keep `.env`, `taste/*/source.*`, `taste/*/.pins/`, `node_modules/`, and `dist/` out of git.
4. **Preserve vendored attribution:** Keep `THIRD_PARTY_NOTICES.md` and `assets/extract-taste/` notices intact.
