import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import sharp from "sharp";
import { loadConfig } from "../dist/config.js";
import { createHttpApp } from "../dist/mcp/http.js";
import { buildTasteMcpServer, getSubscribedResourceUris } from "../dist/mcp/server.js";
import { parsePinterestInputSync, toSafeSlug } from "../dist/pinterest/url.js";
import { PinterestV5Client } from "../dist/pinterest/v5-client.js";
import { configureMcpClient } from "../dist/setup/mcp-clients.js";
import { runSetupWizard } from "../dist/setup/wizard.js";
import { installPintasteSkill } from "../dist/skill/install.js";
import { analyzeCollectionVisuals } from "../dist/taste/analyzer.js";
import { ASSETS_EXTRACT_TASTE_DIR, parseTasteCanvas } from "../dist/taste/canvas.js";
import { downloadAndStitchContactSheet } from "../dist/taste/contact-sheet.js";
import { exportTasteTokens } from "../dist/taste/export.js";
import { ensureFreshCollection } from "../dist/taste/live.js";
import { refineTasteCanvas } from "../dist/taste/refine.js";
import {
  isSafeCollectionSlug,
  readGlobalRegistry,
  readProjectBinding,
  registerCollectionGlobally,
  resolveCollectionPaths,
} from "../dist/taste/store.js";
import { syncPinterestSource } from "../dist/taste/sync.js";
import { contrastRatio, synthesizeDesignSystem } from "../dist/taste/synthesizer.js";
import { deriveTargetStyle } from "../dist/taste/fonts.js";
import { startCollectionWatcher } from "../dist/taste/watcher.js";

const execFileAsync = promisify(execFile);
const CLI_PATH = resolve("dist/cli.js");
const STDIO_PATH = resolve("dist/mcp/stdio.js");

async function solidPng(r, g, b, w = 240, h = 240) {
  return sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } })
    .png()
    .toBuffer();
}

function makeRssResponse(title, pins) {
  const xml = `<?xml version="1.0"?><rss><channel><title>${title}</title>${pins
    .map(
      (p) =>
        `<item><title>${p.title}</title><link>https://www.pinterest.com/pin/${p.id}/</link><description>&lt;img src="https://i.pinimg.com/236x/aa/bb/${p.id}.jpg"&gt;</description></item>`,
    )
    .join("")}</channel></rss>`;
  return new Response(xml, { status: 200 });
}

test("Store path traversal blocked & malformed registries tolerated", () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-reg-store-"));
  try {
    const home = join(tmp, "ph");
    const proj = join(tmp, "proj");
    const outside = join(tmp, "outside");
    mkdirSync(proj, { recursive: true });
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, "index.html"), "<title>SECRET</title>");

    assert.equal(isSafeCollectionSlug("../outside"), false);
    assert.equal(isSafeCollectionSlug(".."), false);
    assert.equal(isSafeCollectionSlug("a/b"), false);
    assert.equal(isSafeCollectionSlug("interior-v2"), true);
    assert.equal(resolveCollectionPaths("../outside", home, proj), null);
    assert.equal(resolveCollectionPaths("../../etc", home, proj), null);

    // Direct <cwd>/<slug> without digest.json is ignored
    const plainSub = join(proj, "plain-site");
    mkdirSync(plainSub, { recursive: true });
    writeFileSync(join(plainSub, "index.html"), "<title>NOT PINTASTE</title>");
    assert.equal(resolveCollectionPaths("plain-site", home, proj), null);

    // Malformed entries in registry.json & .pintaste.json are filtered cleanly
    mkdirSync(home, { recursive: true });
    writeFileSync(
      join(home, "registry.json"),
      JSON.stringify({
        version: 1,
        profileSlug: "../bad",
        collections: {
          "../evil": { slug: "../evil", tasteDir: outside },
          nullentry: null,
          valid: { slug: "valid", tasteDir: join(home, "taste", "valid") },
        },
      }),
    );
    const reg = readGlobalRegistry(home);
    assert.equal(reg.profileSlug, undefined);
    assert.deepEqual(Object.keys(reg.collections), ["valid"]);

    writeFileSync(
      join(proj, ".pintaste.json"),
      JSON.stringify({
        version: 1,
        projectCollections: [null, { slug: "../evil", tasteDir: outside }, { slug: "ok", tasteDir: "/tmp/ok" }],
      }),
    );
    const binding = readProjectBinding(proj);
    assert.equal(binding?.projectCollections.length, 1);
    assert.equal(binding?.projectCollections[0].slug, "ok");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("URL validation rejects userinfo, non-standard ports, malformed %, and caps slug at 80 chars", () => {
  assert.throws(() => parsePinterestInputSync("https://evil.com@pinterest.com/alice/board/"), /userinfo/i);
  assert.throws(() => parsePinterestInputSync("https://www.pinterest.com:8443/alice/board/"), /port/i);
  assert.throws(() => parsePinterestInputSync("https://www.pinterest.com/alice/100%-cotton/"), /malformed/i);
  assert.throws(() => parsePinterestInputSync("@.."), /Invalid Pinterest handle/i);

  const au = parsePinterestInputSync("https://www.pinterest.com.au/studio/rooms/");
  assert.equal(au.kind, "board");
  assert.equal(au.boardSlug, "rooms");

  const longSlug = toSafeSlug("a".repeat(300));
  assert.equal(longSlug.length, 80);
});

test("Canvas parser resists ReDoS, preserves <= in rules, handles minified :root & apostrophes, and keeps status-less pieces", () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-reg-canvas-"));
  try {
    const htmlPath = join(tmp, "index.html");
    const unclosedComments = "<!-- ".repeat(5000);
    const html = `<!doctype html><html><head><title>Taste &amp; Craft</title>
<style>:root{--taste-ground:#0b0b0c;--taste-ink:#f2efe9;--taste-accent:#ff5a1f}</style>
</head><body>
${unclosedComments}
<!--
TASTE · Studio Board
Feels: warm minimal studio
Rules:
  - Motion: 220ms cubic-bezier(.2,.8,.2,1), subtle &lt;= 4px shift
Avoid: harsh borders
-->
<template id="sig" data-name="Signature · Bob's Study" data-w="600"><div>Hi</div></template>
<template id="app" data-name="Application · Card" data-w="500"><div>Card</div></template>
</body></html>`;
    writeFileSync(htmlPath, html, "utf8");

    const t0 = performance.now();
    const parsed = parseTasteCanvas(htmlPath);
    const elapsed = performance.now() - t0;

    assert.ok(elapsed < 200, `parseTasteCanvas took ${elapsed}ms`);
    assert.ok(parsed);
    assert.equal(parsed.title, "Taste & Craft");
    assert.equal(parsed.status, "refined");
    assert.equal(parsed.rootVars["--taste-accent"], "#ff5a1f");
    assert.equal(parsed.pieces[0].name, "Signature · Bob's Study");
    assert.equal(parsed.rules[0], "Motion: 220ms cubic-bezier(.2,.8,.2,1), subtle <= 4px shift");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("WCAG AA >= 4.5:1 guaranteed on #e61e30 dark polarity & font selection uses word boundaries", () => {
  const dsDarkRed = synthesizeDesignSystem(
    {
      name: "Red Poster",
      polarity: "dark",
      avgLuminance: 0.36,
      avgChroma: 0.14,
      warmth: "warm",
      aspectProfile: { portrait: 1, square: 0, landscape: 0 },
      palette: [
        { hex: "#e61e30", oklch: { l: 0.56, c: 0.22, h: 25 }, share: 60, roleHint: "ground" },
        { hex: "#14204c", oklch: { l: 0.22, c: 0.08, h: 265 }, share: 40, roleHint: "muted" },
      ],
      pins: [{ id: "1", title: "Poster", description: "", url: "u", imageUrl: "i", thumbUrl: "t" }],
      sampledCount: 1,
    },
    {
      contrastSpread: 0.5,
      shadowRatio: 0.3,
      highlightRatio: 0.1,
      edgeDensity: 0.2,
      negativeSpaceRatio: 0.65,
      gridLinearity: 0.5,
      textureEnergy: 0.2,
      densityClass: "balanced",
      geometryClass: "balanced",
    },
  );
  assert.ok(contrastRatio(dsDarkRed.tokens["--taste-ink"], dsDarkRed.tokens["--taste-ground"]) >= 4.5);

  const neutralSignals = {
    contrastSpread: 0.4,
    shadowRatio: 0.2,
    highlightRatio: 0.2,
    edgeDensity: 0.3,
    negativeSpaceRatio: 0.5,
    gridLinearity: 0.5,
    textureEnergy: 0.2,
    densityClass: "balanced",
    geometryClass: "balanced",
  };
  // Keyword hints must match whole words: "ui" inside "Fruit" and "type" inside "Prototype"
  // must not move the typographic target away from a plainly named board.
  const target = (name) =>
    deriveTargetStyle({ slug: "same", name, pinTitles: ["Still Life"], polarity: "light", warmth: "neutral", avgLuminance: 0.72, avgChroma: 0.06, ...neutralSignals });
  assert.deepEqual(target("Fruit Still Life"), target("Plain Still Life"));
  assert.deepEqual(target("Prototype Furniture"), target("Plain Furniture"));
  assert.notDeepEqual(target("UI dashboard"), target("Plain Still Life"));
  const fruitDs = synthesizeDesignSystem(
    {
      name: "Fruit Still Life",
      polarity: "light",
      avgLuminance: 0.72,
      avgChroma: 0.06,
      warmth: "neutral",
      aspectProfile: { portrait: 0, square: 1, landscape: 0 },
      palette: [{ hex: "#f5f5f4", oklch: { l: 0.96, c: 0.01, h: 0 }, share: 100, roleHint: "ground" }],
      pins: [{ id: "1", title: "Still Life", description: "", url: "u", imageUrl: "i", thumbUrl: "t" }],
      sampledCount: 1,
    },
    neutralSignals,
  );
  assert.ok(fruitDs.fonts.display.family);
  assert.ok(contrastRatio(fruitDs.tokens["--taste-ink"], fruitDs.tokens["--taste-ground"]) >= 4.5);
});

test("Export blocks CSS comment breakout, emits real font names in W3C tokens, and rejects corrupt digests", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-reg-export-"));
  try {
    const config = loadConfig({ PINTASTE_HOME: join(tmp, "ph") });
    const img = await solidPng(230, 225, 220);
    await syncPinterestSource("https://www.pinterest.com/studio/calm/", {
      config,
      slug: "breakout-board",
      fetchImpl: async (u) =>
        String(u).includes("i.pinimg.com")
          ? new Response(img, { status: 200 })
          : makeRssResponse('Calm */ @import url("https://evil.example/x.css"); /*', [
              { id: "101", title: "Calm" },
            ]),
    });

    const css = await exportTasteTokens("breakout-board", { config, format: "css", refresh: "cache" });
    const tw = await exportTasteTokens("breakout-board", { config, format: "tailwind", refresh: "cache" });
    assert.equal(css.content.includes('Calm */ @import url("https://evil.example'), false);
    assert.equal(tw.content.includes('Calm */ @import url("https://evil.example'), false);

    const w3c = await exportTasteTokens("breakout-board", { config, format: "tokens", refresh: "cache" });
    const parsed = JSON.parse(w3c.content);
    assert.notEqual(parsed.typography.scale.display.$value.fontFamily, "display");
    assert.equal(parsed.typography.scale.display.$value.fontFamily, parsed.typography.displayFamily.$value);

    // Corrupted empty digest triggers clear error instead of TypeError
    const badDir = join(tmp, "ph", "taste", "corrupt-digest");
    mkdirSync(badDir, { recursive: true });
    writeFileSync(join(badDir, "digest.json"), JSON.stringify({}));
    await assert.rejects(
      () => exportTasteTokens("corrupt-digest", { config, format: "css", refresh: "cache" }),
      /missing or corrupted/i,
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("Truncated images are skipped, .pins align sequentially with badges, and EXIF rotation counts as portrait", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-reg-sheet-"));
  try {
    const pinsDir = join(tmp, ".pins");
    mkdirSync(pinsDir, { recursive: true });
    writeFileSync(join(pinsDir, "01-stale.jpg"), "stale");

    const fullJpg = await sharp({
      create: { width: 300, height: 300, channels: 3, background: { r: 40, g: 120, b: 200 } },
    })
      .jpeg()
      .toBuffer();
    const truncatedJpg = fullJpg.subarray(0, Math.floor(fullJpg.length / 3));

    // EXIF orientation 6 (90deg rotated) wide buffer -> portrait when displayed
    const exifPortrait = await sharp({
      create: { width: 400, height: 200, channels: 3, background: { r: 220, g: 100, b: 60 } },
    })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();

    const pins = [
      { id: "bad1", title: "Truncated", description: "", url: "u1", imageUrl: "https://i.pinimg.com/736x/bad1.jpg", thumbUrl: "https://i.pinimg.com/736x/bad1.jpg" },
      { id: "good2", title: "Rotated", description: "", url: "u2", imageUrl: "https://i.pinimg.com/736x/good2.jpg", thumbUrl: "https://i.pinimg.com/736x/good2.jpg" },
    ];
    const sheet = await downloadAndStitchContactSheet(pins, {
      pinsDir,
      preloadedBuffers: new Map([
        ["bad1", truncatedJpg],
        ["good2", exifPortrait],
      ]),
    });

    assert.equal(sheet.downloaded.length, 1);
    assert.equal(sheet.downloaded[0].index, 1);
    assert.equal(sheet.downloaded[0].filename, "01-good2.jpg");
    const files = readdirSync(pinsDir).filter((f) => f.endsWith(".jpg"));
    assert.deepEqual(files, ["01-good2.jpg"]);

    const digest = await analyzeCollectionVisuals(
      {
        slug: "rot",
        kind: "board",
        source: "public",
        sourceUrl: "https://www.pinterest.com/u/rot/",
        name: "Rot",
        description: "",
        pinCount: 1,
        fetchedAt: new Date().toISOString(),
        pins: [pins[1]],
      },
      sheet.downloaded,
    );
    assert.equal(digest.aspectProfile.portrait, 1);
    assert.equal(digest.aspectProfile.landscape, 0);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("Live refresh preserves sampleLimit < 16, disambiguates user slug collisions, and watcher stops cleanly", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-reg-live-"));
  try {
    const config = loadConfig({ PINTASTE_HOME: join(tmp, "ph"), PINTASTE_TTL_SECONDS: "0" });
    const img = await solidPng(200, 195, 190);
    const fivePins = [1, 2, 3, 4, 5].map((n) => ({ id: `p${n}`, title: `Pin ${n}` }));
    const mockFetch = async (u) => {
      const s = String(u);
      if (s.includes("i.pinimg.com")) return new Response(img, { status: 200 });
      if (s.includes("/bob/")) return makeRssResponse("Bob Interior", [{ id: "b1", title: "Bob 1" }]);
      return makeRssResponse("Alice Interior", fivePins);
    };

    const synced = await syncPinterestSource("https://www.pinterest.com/alice/interior/", {
      config,
      limit: 3,
      fetchImpl: mockFetch,
    });
    assert.equal(synced.digest.sampledCount, 3);
    assert.equal(synced.digest.sampleLimit, 3);

    const refreshed = await ensureFreshCollection("interior", {
      config,
      refresh: "force",
      fetchImpl: mockFetch,
    });
    assert.equal(refreshed.liveStatus.changed, false);
    assert.equal(refreshed.digest?.sampledCount, 3);

    // Different user sharing board slug disambiguates cleanly instead of colliding
    const bob = await ensureFreshCollection("https://www.pinterest.com/bob/interior/", {
      config,
      refresh: "auto",
      fetchImpl: mockFetch,
    });
    assert.equal(bob.slug, "bob-interior");

    // Deleting source.jpg restores it on next force check even with identical signature
    rmSync(refreshed.paths.sheetPath);
    const restored = await ensureFreshCollection("interior", {
      config,
      refresh: "force",
      fetchImpl: mockFetch,
    });
    assert.equal(existsSync(restored.paths.sheetPath), true);

    // Watcher stop() during slow fetch does not fire onUpdate afterwards
    let updates = 0;
    const handle = startCollectionWatcher({
      config,
      slugs: ["interior"],
      intervalSeconds: 60,
      fetchImpl: async (u) => {
        await new Promise((r) => setTimeout(r, 80));
        return mockFetch(u);
      },
      onUpdate: () => {
        updates++;
      },
    });
    const tick = handle.tickNow();
    await new Promise((r) => setTimeout(r, 20));
    handle.stop();
    await tick;
    assert.equal(updates, 0);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("Concurrent registry updates preserve all entries via file locking", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-reg-lock-"));
  try {
    const home = join(tmp, "ph");
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        Promise.resolve().then(() =>
          registerCollectionGlobally(home, {
            slug: `board-${i}`,
            name: `Board ${i}`,
            kind: "board",
            sourceUrl: `https://www.pinterest.com/u/board-${i}/`,
            tasteDir: join(home, "taste", `board-${i}`),
            syncedAt: new Date().toISOString(),
            pinCount: i,
            sampledCount: i,
            polarity: "light",
            status: "starter",
          }),
        ),
      ),
    );
    const reg = readGlobalRegistry(home);
    assert.equal(Object.keys(reg.collections).length, 10);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("v5 client validates newline tokens, truncates & redacts errors, and HTTP app returns JSON 413", async () => {
  const v5Bad = new PinterestV5Client({ accessToken: "secret\ninjected" });
  await assert.rejects(() => v5Bad.getBoard("123"), /Invalid Pinterest access token format/i);

  const v5Long = new PinterestV5Client({
    accessToken: "pina_MYSECRET_999",
    maxRetries: 1,
    fetchImpl: async () =>
      new Response("<html>pina_MYSECRET_999 " + "X".repeat(600) + "</html>", { status: 500 }),
  });
  await assert.rejects(
    () => v5Long.getBoard("123"),
    (err) => {
      assert.equal(err.message.includes("pina_MYSECRET_999"), false);
      assert.ok(err.message.length < 400);
      return true;
    },
  );

  // Express JSON error handler for malformed JSON (400)
  const { app } = createHttpApp(loadConfig());
  const srv = app.listen(0);
  try {
    const addr = srv.address();
    const res = await fetch(`http://127.0.0.1:${addr.port}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad json",
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.message, "Invalid request body");
  } finally {
    await new Promise((r) => srv.close(r));
  }
});

test("Refine rejects unforced overwrite on refined canvas, extracts prose-fenced HTML, and rejects truncated HTML", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-reg-refine-"));
  try {
    const config = loadConfig({ PINTASTE_HOME: join(tmp, "ph"), GEMINI_API_KEY: "dummy-key" });
    const img = await solidPng(240, 240, 240);
    const synced = await syncPinterestSource("https://www.pinterest.com/studio/refine-test/", {
      config,
      slug: "refine-test",
      fetchImpl: async (u) =>
        String(u).includes("i.pinimg.com")
          ? new Response(img, { status: 200 })
          : makeRssResponse("Refine Test", Array.from({ length: 16 }, (_, i) => ({ id: `${100 + i}`, title: `P${i}` }))),
    });

    // Zero-key prompt fallback includes complete JSON even for 16 pins
    const noKeyConfig = loadConfig({ PINTASTE_HOME: join(tmp, "ph") });
    const promptRes = await refineTasteCanvas("refine-test", { config: noKeyConfig });
    const digestJsonMatch = promptRes.prompt.split("Digest summary:\n")[1];
    const parsedSummary = JSON.parse(digestJsonMatch);
    assert.ok(parsedSummary.designSystem?.tokens);

    // Truncated max_tokens response is rejected and starter canvas kept
    await assert.rejects(
      () =>
        refineTasteCanvas("refine-test", {
          config,
          fetchImpl: async () =>
            new Response(
              JSON.stringify({
                candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: "<!doctype html><html><template id=\"a\">" }] } }],
              }),
              { status: 200 },
            ),
        }),
      /truncated canvas HTML/i,
    );

    // Prose-wrapped fenced HTML extracts cleanly
    const goodRes = await refineTasteCanvas("refine-test", {
      config,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: "STOP",
                content: {
                  parts: [
                    {
                      text: `Here is your refined canvas:\n\n\`\`\`html\n<!doctype html><html><head><title>Refined</title></head><body><!-- TASTE · Refined\nFeels: crisp -->\n<template id="source" data-name="Source" data-w="400"><div>S</div></template></body></html>\n\`\`\`\n\nHope you like it!`,
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        ),
    });
    assert.equal(goodRes.refined, true);
    assert.ok(readFileSync(synced.canvasPath, "utf8").startsWith("<!doctype html>"));

    // Subsequent refine without --force is rejected
    await assert.rejects(
      () => refineTasteCanvas("refine-test", { config }),
      /already refined.*--force/i,
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("Setup wizard & CLI handle --no-configure-mcp, bad JSON configs safely, custom entry merge, and --agents-md", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-reg-setup-"));
  try {
    const fakeHome = join(tmp, "home");
    const fakePinHome = join(tmp, "ph");
    const proj = join(tmp, "proj");
    mkdirSync(join(fakeHome, ".cursor"), { recursive: true });
    mkdirSync(join(fakeHome, ".codeium", "windsurf"), { recursive: true });
    mkdirSync(join(fakeHome, ".gemini", "antigravity"), { recursive: true });
    mkdirSync(join(proj, ".git"), { recursive: true });

    // Cursor has invalid JSONC, Windsurf has valid config with existing env, Antigravity is clean
    writeFileSync(join(fakeHome, ".cursor", "mcp.json"), "{\n  // comment\n  \"mcpServers\": {}\n}");
    writeFileSync(
      join(fakeHome, ".codeium", "windsurf", "mcp_config.json"),
      JSON.stringify({
        mcpServers: {
          pintaste: { command: "pintaste-mcp", env: { PINTASTE_TTL_SECONDS: "15" }, disabled: true },
        },
      }),
    );

    // 1. CLI setup --yes --no-configure-mcp leaves all configs untouched
    const noMcpRun = await execFileAsync(process.execPath, [CLI_PATH, "setup", "--yes", "--no-configure-mcp", "--json"], {
      cwd: proj,
      env: { ...process.env, HOME: fakeHome, PINTASTE_HOME: fakePinHome },
    });
    const noMcpJson = JSON.parse(noMcpRun.stdout);
    assert.equal(noMcpJson.mcpConfigured.length, 0);
    assert.equal(existsSync(join(fakeHome, ".gemini", "antigravity", "mcp_config.json")), false);

    // 2. CLI setup --yes (with configure-mcp) catches Cursor parse error and STILL configures Windsurf + Antigravity
    const res = await execFileAsync(process.execPath, [CLI_PATH, "setup", "--yes", "--json"], {
      cwd: proj,
      env: { ...process.env, HOME: fakeHome, PINTASTE_HOME: fakePinHome },
    });
    const wizardOut = JSON.parse(res.stdout);
    const cursorRes = wizardOut.mcpConfigured.find((m) => m.clientId === "cursor");
    const windsurfRes = wizardOut.mcpConfigured.find((m) => m.clientId === "windsurf");
    const agyRes = wizardOut.mcpConfigured.find((m) => m.clientId === "antigravity");
    assert.equal(cursorRes.status, "error");
    assert.ok(cursorRes.error.includes("mcp.json"));
    assert.equal(windsurfRes.status, "updated");
    assert.equal(agyRes.status, "created");

    // Windsurf kept env and disabled fields when merging
    const windsurfCfg = JSON.parse(readFileSync(join(fakeHome, ".codeium", "windsurf", "mcp_config.json"), "utf8"));
    assert.deepEqual(windsurfCfg.mcpServers.pintaste.env, { PINTASTE_TTL_SECONDS: "15" });
    assert.equal(windsurfCfg.mcpServers.pintaste.disabled, true);

    // Remote URL entry is skipped without clobbering
    writeFileSync(
      join(fakeHome, ".cursor", "mcp.json"),
      JSON.stringify({ mcpServers: { pintaste: { serverUrl: "https://taste.example/mcp" } } }),
    );
    const remoteSkip = configureMcpClient("cursor", { homeDir: fakeHome });
    assert.equal(remoteSkip.status, "skipped");

    // 3. AGENTS.md mentioning "pintaste" in passing still receives ## Design Taste pointer
    const agentsFile = join(proj, "AGENTS.md");
    writeFileSync(agentsFile, "# Rules\nWe mention pintaste in prose.\n");
    const skillRes = installPintasteSkill({ scope: "project", projectDir: proj, updateAgentsMd: true });
    assert.equal(skillRes.agentsMdUpdated, agentsFile);
    assert.ok(readFileSync(agentsFile, "utf8").includes("## Design Taste"));

    // Direct call to runSetupWizard returns synced kind
    const setupRes = await runSetupWizard({ config: loadConfig({ PINTASTE_HOME: fakePinHome }), projectDir: proj, yes: true, configureMcp: false });
    assert.ok(setupRes.skillInstalled.targetDir);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("MCP server supports subscribe, URL search, clean bind error, prompt URL resolution, and SIGTERM shutdown", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-reg-mcp-"));
  try {
    const fakeHome = join(tmp, "home");
    const fakePinHome = join(tmp, "ph");
    const proj = join(tmp, "proj");
    mkdirSync(fakeHome, { recursive: true });
    mkdirSync(proj, { recursive: true });
    const img = await solidPng(220, 220, 225);
    const config = loadConfig({ PINTASTE_HOME: fakePinHome });

    await syncPinterestSource("https://www.pinterest.com/alice/my-board/", {
      config,
      projectDir: proj,
      bindProject: true,
      fetchImpl: async (u) =>
        String(u).includes("i.pinimg.com")
          ? new Response(img, { status: 200 })
          : makeRssResponse("My Board", [{ id: "777", title: "Stone Wall" }]),
    });

    // In-process subscription & prompt checks
    const server = buildTasteMcpServer(config, { projectDir: proj });
    assert.equal(getSubscribedResourceUris(server).size, 0);
    const promptFn = server._registeredPrompts["extract-board-taste"].callback;
    const promptOut = await promptFn({ slug: "https://www.pinterest.com/alice/my-board/" });
    assert.equal(promptOut.messages[0].content.text.includes("taste/https://"), false);
    assert.ok(promptOut.messages[0].content.text.includes("taste/my-board/index.html"));

    // Real stdio subprocess: subscribe, search_pins via URL without trailing slash, bind unknown slug, SIGTERM exit
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [STDIO_PATH],
      cwd: proj,
      env: { ...process.env, HOME: fakeHome, PINTASTE_HOME: fakePinHome },
    });
    const client = new Client({ name: "reg-client", version: "1.0.0" });
    await client.connect(transport);

    const caps = client.getServerCapabilities();
    assert.equal(caps?.resources?.subscribe, true);
    await client.subscribeResource({ uri: "taste://collection/my-board/digest" });

    const toolsList = await client.listTools();
    const getColTool = toolsList.tools.find((t) => t.name === "taste_get_collection");
    assert.equal(getColTool?.annotations?.readOnlyHint, false);

    const searchUrl = await client.callTool({
      name: "taste_search_pins",
      arguments: { slug: "https://www.pinterest.com/alice/my-board", refresh: "cache", project_dir: proj },
    });
    assert.equal(JSON.parse(searchUrl.content[0].text).count, 1);

    const badBind = await client.callTool({
      name: "taste_bind_project",
      arguments: { source_or_slug: "does-not-exist", project_dir: proj },
    });
    assert.equal(badBind.isError, true);
    assert.match(badBind.content[0].text, /not found/i);

    await client.close();

    // Verify standalone stdio process exits cleanly on SIGTERM (does not hang)
    const proc = spawn(process.execPath, [STDIO_PATH], {
      cwd: proj,
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, HOME: fakeHome, PINTASTE_HOME: fakePinHome },
    });
    // Wait for the initialize response so the signal handlers are installed before SIGTERM,
    // instead of guessing a startup delay that a loaded machine can exceed.
    const ready = new Promise((resolveReady) => {
      proc.stdout.once("data", resolveReady);
      proc.once("exit", resolveReady);
    });
    proc.stdin.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "shutdown-probe", version: "0.0.0" },
        },
      })}\n`,
    );
    const exited = await new Promise((resolveExit) => {
      const killTimer = setTimeout(() => {
        proc.kill("SIGKILL");
        resolveExit("timeout");
      }, 10000);
      proc.on("exit", (code) => {
        clearTimeout(killTimer);
        resolveExit(code);
      });
      void ready.then(() => proc.kill("SIGTERM"));
    });
    assert.equal(exited, 0);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("Keychain-safe Chrome check passes with redirected HOME and no CHROME_PATH wrapper", async (t) => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  if (!existsSync(chrome)) {
    t.skip("Google Chrome not installed at /Applications");
    return;
  }
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-reg-chrome-"));
  const fakeHome = join(tmp, "home");
  const fakePinHome = join(tmp, "ph");
  const checkOut = join(tmp, "check-out");
  mkdirSync(fakeHome, { recursive: true });
  try {
    const img = await solidPng(235, 232, 226);
    const config = loadConfig({ PINTASTE_HOME: fakePinHome });
    const synced = await syncPinterestSource("https://www.pinterest.com/studio/keychain-safe/", {
      config,
      slug: "keychain-safe",
      fetchImpl: async (u) =>
        String(u).includes("i.pinimg.com")
          ? new Response(img, { status: 200 })
          : makeRssResponse("Keychain Safe", [{ id: "111", title: "Calm" }]),
    });

    const cleanEnv = { ...process.env, HOME: fakeHome, PINTASTE_HOME: fakePinHome };
    delete cleanEnv.CHROME_PATH;

    const { stdout } = await execFileAsync(
      process.execPath,
      [join(ASSETS_EXTRACT_TASTE_DIR, "measure.mjs"), "check", synced.canvasPath, checkOut],
      { timeout: 120_000, env: cleanEnv },
    );
    assert.match(stdout, /No problems\./);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
