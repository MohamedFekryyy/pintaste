import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import { loadConfig } from "../dist/config.js";
import { isPinterestInput } from "../dist/pinterest/url.js";
import { configureMcpClient, getClaudeCodeSnippet } from "../dist/setup/mcp-clients.js";
import { exportTasteTokens } from "../dist/taste/export.js";
import { diffPins, ensureFreshCollection, resolveDefaultSlug } from "../dist/taste/live.js";
import { refineTasteCanvas } from "../dist/taste/refine.js";
import { computePinSignature } from "../dist/taste/sync.js";
import { startCollectionWatcher } from "../dist/taste/watcher.js";

async function solidPng(r, g, b) {
  return sharp({ create: { width: 120, height: 120, channels: 3, background: { r, g, b } } })
    .png()
    .toBuffer();
}

function makeBoardRss(pins) {
  const items = pins
    .map(
      (p) => `<item><title>${p.title}</title><link>https://www.pinterest.com/pin/${p.id}/</link>
      <description>&lt;img src="https://i.pinimg.com/236x/aa/bb/${p.id}.jpg"&gt;</description></item>`,
    )
    .join("");
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>Live Board</title>${items}</channel></rss>`;
}

test("isPinterestInput, computePinSignature, and diffPins detect pin changes", () => {
  assert.equal(isPinterestInput("https://www.pinterest.com/user/board/"), true);
  assert.equal(isPinterestInput("@designer"), true);
  assert.equal(isPinterestInput("v5:board:123456"), true);
  assert.equal(isPinterestInput("my-local-slug"), false);

  const p1 = { id: "1", title: "One", description: "", url: "u1", imageUrl: "img1", thumbUrl: "t1" };
  const p2 = { id: "2", title: "Two", description: "", url: "u2", imageUrl: "img2", thumbUrl: "t2" };

  assert.notEqual(computePinSignature([p1]), computePinSignature([p1, p2]));
  const diff = diffPins([p1], [p1, p2]);
  assert.equal(diff.newPins.length, 1);
  assert.equal(diff.newPins[0].id, "2");
  assert.equal(diff.removedPinsCount, 0);
});

test("ensureFreshCollection syncs URL on the fly, detects new pins, preserves refined canvas, and handles offline fallback", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-live-"));
  const homeDir = join(tmp, "home");
  const projectDir = join(tmp, "proj");

  try {
    let remotePins = [{ id: "101", title: "Warm Cream" }];
    const img1 = await solidPng(245, 240, 232);
    const img2 = await solidPng(12, 12, 16);

    let failNetwork = false;
    let fetchCalls = 0;
    const mockFetch = async (input) => {
      if (failNetwork) throw new Error("network down");
      const u = String(input);
      if (u.endsWith(".rss")) {
        fetchCalls++;
        return new Response(makeBoardRss(remotePins), { status: 200 });
      }
      if (u.includes("/101.jpg")) return new Response(img1, { status: 200 });
      if (u.includes("/102.jpg")) return new Response(img2, { status: 200 });
      return new Response("<html></html>", { status: 200 });
    };

    const config = loadConfig({ PINTASTE_HOME: homeDir, PINTASTE_TTL_SECONDS: "300" });

    // 1. Zero-setup URL direct sync
    const first = await ensureFreshCollection("https://www.pinterest.com/studio/live-board/", {
      config,
      projectDir,
      bindProjectIfNew: true,
      fetchImpl: mockFetch,
    });
    assert.equal(first.slug, "live-board");
    assert.equal(first.liveStatus.changed, true);
    assert.equal(first.digest.pins.length, 1);
    assert.equal(resolveDefaultSlug(homeDir, projectDir), "live-board");

    // 2. Within TTL: does not hit network
    const callsBeforeCached = fetchCalls;
    const cached = await ensureFreshCollection(undefined, {
      config,
      projectDir,
      refresh: "auto",
      fetchImpl: mockFetch,
    });
    assert.equal(fetchCalls, callsBeforeCached);
    assert.equal(cached.liveStatus.checked, false);

    // 3. Mark canvas as refined, add a new pin remotely, and force live check
    const refinedHtml = `<!doctype html><html><head><title>Taste · Live Board</title>
<style>:root { --taste-ground: #f5f0e8; }</style></head><body>
<!--
TASTE · Live Board
Source: https://www.pinterest.com/studio/live-board/
Feels: warm minimal paper
Rules: - Ground #f5f0e8 with 1px hairline
Avoid: harsh pure black
-->
<template id="source" data-name="Source" data-w="720"></template>
<template id="palette" data-name="Palette" data-w="640"></template>
<template id="signature" data-name="Signature · Card" data-w="640"></template>
<template id="application" data-name="Application · Badge" data-w="420"></template>
</body></html>`;
    writeFileSync(first.paths.canvasPath, refinedHtml, "utf8");

    remotePins = [
      { id: "101", title: "Warm Cream" },
      { id: "102", title: "Obsidian Card" },
    ];

    const updated = await ensureFreshCollection("live-board", {
      config,
      projectDir,
      refresh: "force",
      fetchImpl: mockFetch,
    });

    assert.equal(updated.liveStatus.checked, true);
    assert.equal(updated.liveStatus.changed, true);
    assert.equal(updated.liveStatus.newPinsCount, 1);
    assert.equal(updated.liveStatus.newPins[0].id, "102");
    assert.equal(updated.digest.pins.length, 2);
    assert.equal(updated.canvas.status, "refined");
    assert.ok(updated.liveStatus.canvasDriftNote);
    assert.ok(readFileSync(first.paths.canvasPath, "utf8").includes("Signature · Card"));

    // 4. Offline graceful stale fallback
    failNetwork = true;
    const stale = await ensureFreshCollection("live-board", {
      config,
      projectDir,
      refresh: "force",
      fetchImpl: mockFetch,
    });
    assert.equal(stale.liveStatus.stale, true);
    assert.ok(stale.liveStatus.error);
    assert.equal(stale.digest.pins.length, 2);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("startCollectionWatcher fires onUpdate when remote pins change", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-watch-"));
  const homeDir = join(tmp, "home");
  const projectDir = join(tmp, "proj");
  try {
    let remotePins = [{ id: "201", title: "Pin 1" }];
    const img1 = await solidPng(20, 20, 22);
    const img2 = await solidPng(230, 80, 30);

    const mockFetch = async (input) => {
      const u = String(input);
      if (u.endsWith(".rss")) return new Response(makeBoardRss(remotePins), { status: 200 });
      if (u.includes("/201.jpg")) return new Response(img1, { status: 200 });
      if (u.includes("/202.jpg")) return new Response(img2, { status: 200 });
      return new Response("<html></html>", { status: 200 });
    };

    const config = loadConfig({ PINTASTE_HOME: homeDir, PINTASTE_TTL_SECONDS: "0" });
    await ensureFreshCollection("https://www.pinterest.com/studio/watch-board/", {
      config,
      projectDir,
      bindProjectIfNew: true,
      fetchImpl: mockFetch,
    });

    const events = [];
    const watcher = startCollectionWatcher({
      config,
      projectDir,
      intervalSeconds: 60,
      fetchImpl: mockFetch,
      onUpdate: (ev) => {
        events.push(ev);
      },
    });

    // Unchanged tick -> no event
    await watcher.tickNow();
    assert.equal(events.length, 0);

    // Add pin -> tick fires onUpdate
    remotePins = [
      { id: "201", title: "Pin 1" },
      { id: "202", title: "Pin 2" },
    ];
    await watcher.tickNow();
    watcher.stop();

    assert.equal(events.length, 1);
    assert.equal(events[0].slug, "watch-board");
    assert.equal(events[0].liveStatus.newPinsCount, 1);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("configureMcpClient safely merges pintaste into existing MCP configs", () => {
  const tmpHome = mkdtempSync(join(tmpdir(), "pintaste-mcpcfg-"));
  try {
    const cursorDir = join(tmpHome, ".cursor");
    mkdirSync(cursorDir, { recursive: true });
    const cursorPath = join(cursorDir, "mcp.json");
    writeFileSync(
      cursorPath,
      JSON.stringify({ mcpServers: { existingTool: { command: "npx", args: ["other"] } } }),
      "utf8",
    );

    const r1 = configureMcpClient("cursor", {
      homeDir: tmpHome,
      stdioScriptPath: "/opt/pintaste/dist/mcp/stdio.js",
    });
    assert.equal(r1.status, "updated");

    const parsed = JSON.parse(readFileSync(cursorPath, "utf8"));
    assert.deepEqual(parsed.mcpServers.existingTool, { command: "npx", args: ["other"] });
    assert.deepEqual(parsed.mcpServers.pintaste, {
      command: "node",
      args: ["/opt/pintaste/dist/mcp/stdio.js"],
    });

    const r2 = configureMcpClient("cursor", {
      homeDir: tmpHome,
      stdioScriptPath: "/opt/pintaste/dist/mcp/stdio.js",
    });
    assert.equal(r2.status, "unchanged");

    const claudeDry = configureMcpClient("claude-desktop", {
      homeDir: tmpHome,
      platform: "darwin",
      dryRun: true,
    });
    assert.equal(claudeDry.status, "created");
    assert.equal(existsSync(claudeDry.configPath), false);
  } finally {
    rmSync(tmpHome, { recursive: true, force: true });
  }
});

test("installed copies configure MCP clients to run npx pintaste@latest", () => {
  const tmpHome = mkdtempSync(join(tmpdir(), "pintaste-mcpnpx-"));
  const npxCopy = "/Users/me/.npm/_npx/abc123/node_modules/pintaste/dist/mcp/stdio.js";
  const latest = { command: "npx", args: ["-y", "pintaste@latest", "mcp"] };
  try {
    const cursorDir = join(tmpHome, ".cursor");
    mkdirSync(cursorDir, { recursive: true });
    const cursorPath = join(cursorDir, "mcp.json");

    // An older setup pinned the client to one npx cache copy; rerunning setup moves it to @latest.
    writeFileSync(
      cursorPath,
      JSON.stringify({ mcpServers: { pintaste: { command: "node", args: [npxCopy], env: { PINTASTE_TTL_SECONDS: "30" } } } }),
    );
    const r1 = configureMcpClient("cursor", { homeDir: tmpHome, stdioScriptPath: npxCopy });
    assert.equal(r1.status, "updated");
    const cfg = JSON.parse(readFileSync(cursorPath, "utf8"));
    assert.deepEqual(cfg.mcpServers.pintaste, { ...latest, env: { PINTASTE_TTL_SECONDS: "30" } });

    const r2 = configureMcpClient("cursor", { homeDir: tmpHome, stdioScriptPath: npxCopy });
    assert.equal(r2.status, "unchanged");

    // The README form (no version) is ours and moves to @latest too.
    writeFileSync(cursorPath, JSON.stringify({ mcpServers: { pintaste: { command: "npx", args: ["-y", "pintaste", "mcp"] } } }));
    assert.equal(configureMcpClient("cursor", { homeDir: tmpHome, stdioScriptPath: npxCopy }).status, "updated");
    assert.deepEqual(JSON.parse(readFileSync(cursorPath, "utf8")).mcpServers.pintaste, latest);

    // A version someone pinned on purpose is left alone.
    const pinned = { command: "npx", args: ["-y", "pintaste@0.5.0", "mcp"] };
    writeFileSync(cursorPath, JSON.stringify({ mcpServers: { pintaste: pinned } }));
    assert.equal(configureMcpClient("cursor", { homeDir: tmpHome, stdioScriptPath: npxCopy }).status, "skipped");
    assert.deepEqual(JSON.parse(readFileSync(cursorPath, "utf8")).mcpServers.pintaste, pinned);

    // A source checkout keeps launching its own build.
    assert.equal(getClaudeCodeSnippet(npxCopy), "claude mcp add pintaste -- npx -y pintaste@latest mcp");
    assert.equal(
      getClaudeCodeSnippet("/src/pintaste/dist/mcp/stdio.js"),
      'claude mcp add pintaste -- node "/src/pintaste/dist/mcp/stdio.js"',
    );
  } finally {
    rmSync(tmpHome, { recursive: true, force: true });
  }
});

test("empty public board scaffolds cleanly and auto-populates when first pin is added", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-empty-"));
  const homeDir = join(tmp, "home");
  const projectDir = join(tmp, "proj");
  try {
    let remotePins = [];
    const img1 = await solidPng(220, 210, 195);

    const mockFetch = async (input) => {
      const u = String(input);
      if (u.endsWith(".rss")) return new Response(makeBoardRss(remotePins), { status: 200 });
      if (u.includes("/301.jpg")) return new Response(img1, { status: 200 });
      return new Response("<html></html>", { status: 200 });
    };

    const config = loadConfig({ PINTASTE_HOME: homeDir, PINTASTE_TTL_SECONDS: "0" });

    // Initial sync with 0 pins
    const emptyRes = await ensureFreshCollection("https://www.pinterest.com/studio/new-board/", {
      config,
      projectDir,
      bindProjectIfNew: true,
      fetchImpl: mockFetch,
    });
    assert.equal(emptyRes.slug, "new-board");
    assert.equal(emptyRes.digest.sampledCount, 0);
    assert.equal(emptyRes.digest.pinSignature, "empty");
    assert.equal(existsSync(emptyRes.paths.canvasPath), true);
    assert.equal(existsSync(emptyRes.paths.sheetPath), false);

    // Add first pin remotely -> live refresh populates source.jpg & digest
    remotePins = [{ id: "301", title: "First Reference" }];
    const populated = await ensureFreshCollection("new-board", {
      config,
      projectDir,
      refresh: "force",
      fetchImpl: mockFetch,
    });
    assert.equal(populated.liveStatus.changed, true);
    assert.equal(populated.liveStatus.newPinsCount, 1);
    assert.equal(populated.digest.sampledCount, 1);
    assert.equal(existsSync(populated.paths.sheetPath), true);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("exportTasteTokens emits css, tailwind, and W3C tokens, and refineTasteCanvas falls back to agent prompt", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-export-"));
  const homeDir = join(tmp, "home");
  const projectDir = join(tmp, "proj");
  try {
    const img1 = await solidPng(242, 238, 230);
    const mockFetch = async (input) => {
      const u = String(input);
      if (u.endsWith(".rss")) {
        return new Response(makeBoardRss([{ id: "401", title: "Minimal Plaster" }]), { status: 200 });
      }
      if (u.includes("/401.jpg")) return new Response(img1, { status: 200 });
      return new Response("<html></html>", { status: 200 });
    };

    const config = loadConfig({ PINTASTE_HOME: homeDir });
    await ensureFreshCollection("https://www.pinterest.com/studio/plaster-ui/", {
      config,
      projectDir,
      bindProjectIfNew: true,
      fetchImpl: mockFetch,
    });

    const cssOut = await exportTasteTokens("plaster-ui", { config, projectDir, format: "css" });
    assert.ok(cssOut.content.includes(":root {"));
    assert.ok(cssOut.content.includes("@import url("));

    const twOut = await exportTasteTokens("plaster-ui", { config, projectDir, format: "tailwind" });
    assert.ok(twOut.content.includes("@theme {"));
    assert.ok(twOut.content.includes("--color-ground:"));

    const jsonOut = await exportTasteTokens("plaster-ui", { config, projectDir, format: "tokens" });
    const doc = JSON.parse(jsonOut.content);
    assert.ok(doc.color.ground.$value);
    assert.ok(doc.typography.scale.display.$value.fontSize);

    const refineFallback = await refineTasteCanvas("plaster-ui", { config, projectDir });
    assert.equal(refineFallback.refined, false);
    assert.ok(refineFallback.prompt.includes("source.jpg"));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
