import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import { loadConfig } from "../dist/config.js";
import { analyzeCollectionVisuals, rgbToOklch } from "../dist/taste/analyzer.js";
import { parseTasteCanvas, writeTasteCanvasDirectory } from "../dist/taste/canvas.js";
import { downloadAndStitchContactSheet } from "../dist/taste/contact-sheet.js";
import {
  listAllSyncedCollections,
  resolveCollectionPaths,
  upsertProjectBinding,
} from "../dist/taste/store.js";
import { syncPinterestSource } from "../dist/taste/sync.js";

async function makeSolidPng(r, g, b, width = 160, height = 220) {
  return sharp({
    create: { width, height, channels: 3, background: { r, g, b } },
  })
    .png()
    .toBuffer();
}

test("rgbToOklch maps neutral dark and warm saturated colors accurately", () => {
  const dark = rgbToOklch(12, 12, 14);
  assert.ok(dark.l < 0.25);
  assert.ok(dark.c < 0.02);

  const orange = rgbToOklch(255, 79, 0);
  assert.ok(orange.c > 0.15);
  assert.ok(orange.h > 20 && orange.h < 50);
});

test("contact sheet, visual analyzer, canvas scaffolder, and canvas parser round-trip", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-engine-"));
  try {
    const pins = [
      {
        id: "p1",
        title: "Dark Ground",
        description: "Editorial dark card",
        url: "https://www.pinterest.com/pin/p1/",
        imageUrl: "https://i.pinimg.com/736x/p1.jpg",
        thumbUrl: "https://i.pinimg.com/236x/p1.jpg",
        domain: "example.design",
      },
      {
        id: "p2",
        title: "Charcoal Panel",
        description: "Surface",
        url: "https://www.pinterest.com/pin/p2/",
        imageUrl: "https://i.pinimg.com/736x/p2.jpg",
        thumbUrl: "https://i.pinimg.com/236x/p2.jpg",
        domain: "example.design",
      },
      {
        id: "p3",
        title: "Vermilion Accent",
        description: "Accent",
        url: "https://www.pinterest.com/pin/p3/",
        imageUrl: "https://i.pinimg.com/736x/p3.jpg",
        thumbUrl: "https://i.pinimg.com/236x/p3.jpg",
      },
    ];

    const buffers = new Map([
      ["p1", await makeSolidPng(14, 14, 16, 200, 300)],
      ["p2", await makeSolidPng(28, 28, 32, 200, 300)],
      ["p3", await makeSolidPng(255, 79, 0, 200, 200)],
    ]);

    const pinsDir = join(tmp, "dark-editorial", ".pins");
    const sheet = await downloadAndStitchContactSheet(pins, {
      limit: 16,
      preloadedBuffers: buffers,
      pinsDir,
    });

    assert.equal(sheet.downloaded.length, 3);
    assert.ok(sheet.width > 1000 && sheet.height > 300);
    const sheetMeta = await sharp(sheet.sheetBuffer).metadata();
    assert.equal(sheetMeta.format, "jpeg");
    assert.ok(existsSync(join(pinsDir, "01-p1.jpg")));

    const collection = {
      slug: "dark-editorial",
      kind: "board",
      source: "public",
      sourceUrl: "https://www.pinterest.com/studio/dark-editorial/",
      name: "Dark Editorial",
      description: "Moody editorial UI",
      pinCount: 3,
      fetchedAt: "2026-12-06T12:00:00.000Z",
      pins,
    };

    const digest = await analyzeCollectionVisuals(collection, sheet.downloaded);
    assert.equal(digest.polarity, "dark");
    assert.equal(digest.aspectProfile.portrait, 2);
    assert.equal(digest.aspectProfile.square, 1);
    const totalShare = digest.palette.reduce((sum, s) => sum + s.share, 0);
    assert.equal(totalShare, 100);
    assert.equal(digest.topDomains[0].domain, "example.design");
    assert.ok(digest.signals);
    assert.ok(digest.signals.negativeSpaceRatio >= 0 && digest.signals.negativeSpaceRatio <= 1);
    assert.ok(["minimal", "balanced", "dense"].includes(digest.signals.densityClass));
    assert.ok(["architectural", "balanced", "organic"].includes(digest.signals.geometryClass));
    assert.ok(digest.designSystem);
    assert.ok(digest.designSystem.fonts.display.family);
    assert.equal(digest.designSystem.typeScale.length, 6);
    assert.ok(digest.designSystem.tokens["--taste-ground"]);

    const tasteDir = join(tmp, "dark-editorial");
    const { canvasPath, createdStarter } = writeTasteCanvasDirectory(tasteDir, digest, {
      sheetBuffer: sheet.sheetBuffer,
      sheetWidth: sheet.width,
      sheetHeight: sheet.height,
    });
    assert.equal(createdStarter, true);
    assert.ok(existsSync(join(tasteDir, "canvas.js")));
    assert.ok(readFileSync(join(tasteDir, ".gitignore"), "utf8").includes("source.*"));

    const parsedStarter = parseTasteCanvas(canvasPath);
    assert.ok(parsedStarter);
    assert.equal(parsedStarter.status, "starter");
    assert.ok(parsedStarter.rootVars["--taste-ground"]);
    const starterIds = parsedStarter.pieces.map((p) => p.id);
    assert.deepEqual(
      starterIds.slice(0, 8),
      ["source", "palette", "fonts", "type-scale", "signature", "surfaces", "controls", "application"],
    );
    assert.ok(starterIds.includes("reading"), "starter explains what was measured");

    // Simulate an agent refining index.html via extract-taste, then re-syncing without --force
    const refinedHtml = `<!doctype html><html><head><title>Taste · Dark Editorial</title>
<style>:root { --taste-ground: #0e0e10; --taste-accent: #ff4f00; }</style></head><body>
<!--
TASTE · Dark Editorial
Source: https://www.pinterest.com/studio/dark-editorial/
Feels: dense technical dark editorial
Rules: - Ink #ededed on #0e0e10; accent #ff4f00 only for primary action
       - Radius 6px on controls, 1px hairline at 8% white
Avoid: saturated gradients
-->
<template id="source" data-name="Source · Dark Editorial" data-w="720"></template>
<template id="palette" data-name="Palette · dark ground" data-w="640"></template>
<template id="signature" data-name="Signature · Editorial grid" data-w="720"></template>
<template id="application" data-name="Application · Settings card" data-w="560"></template>
</body></html>`;
    writeFileSync(canvasPath, refinedHtml, "utf8");

    const resync = writeTasteCanvasDirectory(tasteDir, digest, {
      sheetBuffer: sheet.sheetBuffer,
      sheetWidth: sheet.width,
      sheetHeight: sheet.height,
      force: false,
    });
    assert.equal(resync.createdStarter, false);

    const parsedRefined = parseTasteCanvas(canvasPath);
    assert.ok(parsedRefined);
    assert.equal(parsedRefined.status, "refined");
    assert.equal(parsedRefined.feels, "dense technical dark editorial");
    assert.equal(parsedRefined.rules.length, 2);
    assert.equal(parsedRefined.pieces.length, 4);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("syncPinterestSource and project bindings resolve project collections before global", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-sync-"));
  const homeDir = join(tmp, "home");
  const projectDir = join(tmp, "my-app");
  try {
    const config = loadConfig({ PINTASTE_HOME: homeDir });
    const imgBuf = await makeSolidPng(245, 242, 235, 180, 180);

    const mockFetch = async (input) => {
      const u = String(input);
      if (u.endsWith(".rss")) {
        return new Response(
          `<?xml version="1.0"?><rss version="2.0"><channel><title>Warm Paper</title>
            <item><title>Paper 1</title><link>https://www.pinterest.com/pin/101/</link>
            <description>&lt;img src="https://i.pinimg.com/236x/01/02/03/101.jpg"&gt;</description></item>
          </channel></rss>`,
          { status: 200 },
        );
      }
      if (u.includes("i.pinimg.com")) {
        return new Response(imgBuf, { status: 200 });
      }
      return new Response("<html></html>", { status: 200 });
    };

    const res = await syncPinterestSource("https://www.pinterest.com/studio/warm-paper/", {
      config,
      projectDir,
      bindProject: true,
      fetchImpl: mockFetch,
    });

    assert.equal(res.slug, "warm-paper");
    assert.ok(existsSync(join(projectDir, ".pintaste.json")));
    assert.ok(existsSync(join(projectDir, "taste", "warm-paper", "index.html")));

    const resolved = resolveCollectionPaths("warm-paper", homeDir, projectDir);
    assert.ok(resolved);
    assert.equal(resolved.scope, "project");

    const listing = listAllSyncedCollections(homeDir, projectDir);
    assert.equal(listing.collections.length, 1);
    assert.equal(listing.projectBindings.length, 1);

    // Ensure upsertProjectBinding preserves clean deduplication
    const updated = upsertProjectBinding(projectDir, {
      slug: "warm-paper",
      sourceUrl: res.digest.sourceUrl,
      kind: "board",
      tasteDir: res.tasteDir,
      syncedAt: res.digest.fetchedAt,
    });
    assert.equal(updated.projectCollections.length, 1);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
