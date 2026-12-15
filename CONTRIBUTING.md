# Contributing to pintaste

Thank you for helping make `pintaste` better for designers and agent workflows!

## Local Development

```bash
git clone https://github.com/MohamedFekryyy/pintaste.git
cd pintaste
npm install
npm run typecheck
npm test
```

## Pull Request Checklist

1. **Keep checks green:** Run `npm run typecheck && npm run build && npm test` before opening a PR.
2. **Keep documentation in sync:** Whenever you change CLI commands (`src/cli.ts`), MCP tools/resources/prompts (`src/mcp/server.ts`), environment variables (`src/config.ts`), or the taste pipeline (`src/taste/`), update the matching docs (`README.md`, `ARCHITECTURE.md`, `docs/*.md`, `CHANGELOG.md`, `skills/pintaste/SKILL.md`, `.env.example`).
3. **Never commit secrets or reference imagery:** Keep `.env`, `taste/*/source.*`, `taste/*/.pins/`, `node_modules/`, and `dist/` out of git.
4. **Preserve attributions:** Keep `THIRD_PARTY_NOTICES.md` and `assets/extract-taste/` notices intact.
5. **Scope changes cleanly:** Add deterministic offline unit tests under `test/` (mocking HTTP via `fetchImpl` or synthetic `sharp` buffers so `npm test` runs offline).

## Releasing

1. In the release PR, bump `version` in `package.json`, `server.json` (both fields) and `MCP_SERVER_VERSION` in `src/mcp/server.ts` (`test/release-metadata.test.js` checks they match), and add a `CHANGELOG.md` entry.
2. After merging, tag the merge commit and push the tag:
   ```bash
   git tag -a v0.6.3 -m v0.6.3
   git push origin v0.6.3
   ```
3. `.github/workflows/release.yml` runs the checks, creates the GitHub Release with the packed tarball, and publishes to npm through [trusted publishing](https://docs.npmjs.com/trusted-publishers): no npm token is stored in the repository. It refuses a tag that does not match `package.json` and skips a version that is already on npm.

Once npm has the package, `.github/workflows/mcp-registry.yml` publishes `server.json` to the official MCP Registry. To publish a tag the registry is missing, run it by hand: **Actions → MCP Registry → Run workflow**.

If the publish step fails, the **Check trusted publishing** step prints how the run identified itself and npm's reason. After fixing it, retry without moving the tag: **Actions → Release → Run workflow**, with the tag (for example `v0.7.1`).

Trusted publishing is configured on npmjs.com under the package's **Settings → Trusted Publisher**: GitHub Actions, repository `MohamedFekryyy/pintaste`, workflow `release.yml`.
