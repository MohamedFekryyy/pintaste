# Public Launch Checklist

Follow these steps in order when you are ready to make `MohamedFekryyy/pintaste` public and publish `pintaste` to npm.

---

## 1. Flip Repository Public & Set Social Preview

1. Make the repository public:
   ```bash
   gh repo edit MohamedFekryyy/pintaste --visibility public
   ```
2. Upload `assets/cover.png` (`1280×640`) as the GitHub Social Preview image:
   - Open **GitHub → `MohamedFekryyy/pintaste` → Settings → General → Social preview → Edit → Upload an image** and pick `assets/cover.png`.
3. *(Optional)* Enable **GitHub Discussions** in **Settings → Features** for design showcases and community Q&A.

---

## 2. Publish to npm (`npx pintaste`)

```bash
npm login
npm pack --dry-run      # verify tarball contents
npm publish --access public
```

After publishing once, set an `NPM_TOKEN` repository secret in **GitHub → Settings → Secrets and variables → Actions** so future `v*` tag pushes auto-publish via `.github/workflows/release.yml`.

---

## 3. Create the `v0.3.0` Release

```bash
git tag v0.3.0
git push origin v0.3.0
```

This triggers `.github/workflows/release.yml` to run CI, attach the `.tgz`, and publish a GitHub Release.

---

## 4. Launch & Directory Submissions (First 24–48 Hours)

1. **X / Twitter (15-second visual demo):**
   Record a short clip showing: `pintaste <board-url>` → `pintaste open` (panning the 8-piece canvas) → `pintaste export --format tailwind`. Visual demos drive the highest conversion for designer-agent tools.
2. **Hacker News (Show HN):**
   - Title: `Show HN: Pintaste – Turn Pinterest boards into live-code taste canvases and MCP`
   - Best window: Tuesday–Thursday morning US Eastern time.
3. **Agent Skill & MCP Registries (long-tail organic traffic):**
   - Open a PR to [`VoltAgent/awesome-agent-skills`](https://github.com/VoltAgent/awesome-agent-skills)
   - Open a PR to [`punkpeye/awesome-mcp-servers`](https://github.com/punkpeye/awesome-mcp-servers)
   - Submit to **Smithery**, **Glama**, and **DevHunt**
   - Share technical breakdown in `r/ClaudeAI` and `r/webdev`
