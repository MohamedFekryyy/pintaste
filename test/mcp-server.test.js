import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import sharp from "sharp";
import { loadConfig } from "../dist/config.js";
import { analyzeCollectionVisuals } from "../dist/taste/analyzer.js";
import { writeTasteCanvasDirectory } from "../dist/taste/canvas.js";
import { addComment } from "../dist/taste/comments.js";
import { downloadAndStitchContactSheet } from "../dist/taste/contact-sheet.js";
import { registerCollectionGlobally, upsertProjectBinding } from "../dist/taste/store.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");

test("MCP stdio server lists 13 tools, resources, prompts, and returns base64 image moodboard", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-mcp-test-"));
  const homeDir = join(tmp, "home");
  const projectDir = join(tmp, "proj");

  try {
    // Seed a synced collection cleanly inside the temp workspace
    const png = await sharp({
      create: { width: 120, height: 160, channels: 3, background: { r: 22, g: 24, b: 28 } },
    })
      .png()
      .toBuffer();

    const pins = [
      {
        id: "pin1",
        title: "Obsidian Card",
        description: "Dark UI card",
        url: "https://www.pinterest.com/pin/pin1/",
        imageUrl: "https://i.pinimg.com/736x/pin1.jpg",
        thumbUrl: "https://i.pinimg.com/236x/pin1.jpg",
      },
    ];
    const sheet = await downloadAndStitchContactSheet(pins, {
      preloadedBuffers: new Map([["pin1", png]]),
    });
    const digest = await analyzeCollectionVisuals(
      {
        slug: "obsidian-ui",
        kind: "board",
        source: "public",
        sourceUrl: "https://www.pinterest.com/tester/obsidian-ui/",
        name: "Obsidian UI",
        description: "Dark interfaces",
        pinCount: 1,
        fetchedAt: "2026-12-06T12:00:00.000Z",
        pins,
      },
      sheet.downloaded,
    );
    const tasteDir = join(projectDir, "taste", "obsidian-ui");
    writeTasteCanvasDirectory(tasteDir, digest, {
      sheetBuffer: sheet.sheetBuffer,
      sheetWidth: sheet.width,
      sheetHeight: sheet.height,
    });
    const config = loadConfig({ PINTASTE_HOME: homeDir });
    registerCollectionGlobally(config.pintasteHome, {
      slug: "obsidian-ui",
      name: "Obsidian UI",
      kind: "board",
      sourceUrl: digest.sourceUrl,
      tasteDir,
      syncedAt: digest.fetchedAt,
      pinCount: 1,
      sampledCount: 1,
      polarity: digest.polarity,
      status: "starter",
    });
    upsertProjectBinding(projectDir, {
      slug: "obsidian-ui",
      sourceUrl: digest.sourceUrl,
      kind: "board",
      tasteDir,
      syncedAt: digest.fetchedAt,
    });

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [join(REPO_ROOT, "dist/mcp/stdio.js")],
      cwd: projectDir,
      env: { ...process.env, PINTASTE_HOME: homeDir },
    });

    const client = new Client({ name: "pintaste-test-client", version: "0.1.0" });
    await client.connect(transport);

    try {
      const toolsResp = await client.listTools();
      const toolNames = toolsResp.tools.map((t) => t.name).sort();
      assert.deepEqual(toolNames, [
        "taste_bind_project",
        "taste_check_canvas",
        "taste_export_tokens",
        "taste_get_collection",
        "taste_get_comments",
        "taste_get_moodboard",
        "taste_get_profile",
        "taste_list_collections",
        "taste_open_review",
        "taste_resolve_comments",
        "taste_search_pins",
        "taste_sync_source",
        "taste_update_tokens",
      ]);

      const resourcesResp = await client.listResources();
      assert.ok(resourcesResp.resources.some((r) => r.uri === "taste://collections"));

      const promptsResp = await client.listPrompts();
      assert.ok(promptsResp.prompts.some((p) => p.name === "extract-board-taste"));
      assert.ok(promptsResp.prompts.some((p) => p.name === "apply-board-comments"));

      // Comment mode: a comment left on the board goes through the agent's three calls.
      addComment(tasteDir, { text: "Warmer accent, please", piece: "palette", pieceName: "Palette" });
      const got = JSON.parse(
        (await client.callTool({ name: "taste_get_comments", arguments: { project_dir: projectDir } })).content[0].text,
      );
      assert.equal(got.comments.length, 1);
      assert.equal(got.comments[0].status, "working");
      const upd = await client.callTool({
        name: "taste_update_tokens",
        arguments: { project_dir: projectDir, tokens: { "--taste-accent": "#ec8a4e" } },
      });
      assert.ok(!upd.isError, upd.content[0].text);
      assert.equal(JSON.parse(upd.content[0].text).changes[0].after, "#ec8a4e");
      const res = JSON.parse(
        (
          await client.callTool({
            name: "taste_resolve_comments",
            arguments: { project_dir: projectDir, reply: "Warmed the accent." },
          })
        ).content[0].text,
      );
      assert.equal(res.revision, 2);
      assert.equal(res.resolved[0].status, "applied");
      const bad = await client.callTool({
        name: "taste_update_tokens",
        arguments: { project_dir: projectDir, tokens: { "--taste-accent": "red; } body { display: none" } },
      });
      assert.equal(bad.isError, true);

      const listCall = await client.callTool({
        name: "taste_list_collections",
        arguments: { project_dir: projectDir },
      });
      const listJson = JSON.parse(listCall.content[0].text);
      assert.equal(listJson.collections[0].slug, "obsidian-ui");

      const colCall = await client.callTool({
        name: "taste_get_collection",
        arguments: { project_dir: projectDir, refresh: "cache" },
      });
      const colJson = JSON.parse(colCall.content[0].text);
      assert.equal(colJson.slug, "obsidian-ui");
      assert.equal(colJson.liveStatus.mode, "cache");
      assert.equal(colJson.canvas.status, "starter");
      assert.ok(colJson.canvas.rootVars["--taste-ground"]);

      const moodCall = await client.callTool({
        name: "taste_get_moodboard",
        arguments: { project_dir: projectDir, refresh: "cache" },
      });
      assert.equal(moodCall.content.length, 2);
      assert.equal(moodCall.content[0].type, "text");
      assert.equal(moodCall.content[1].type, "image");
      assert.equal(moodCall.content[1].mimeType, "image/jpeg");
      assert.ok(moodCall.content[1].data.length > 100);

      const exportCss = await client.callTool({
        name: "taste_export_tokens",
        arguments: { project_dir: projectDir, format: "css", refresh: "cache" },
      });
      assert.ok(exportCss.content[0].text.includes("--taste-ground:"));

      const exportTw = await client.callTool({
        name: "taste_export_tokens",
        arguments: { project_dir: projectDir, format: "tailwind", refresh: "cache" },
      });
      assert.ok(exportTw.content[0].text.includes("@theme"));

      const exportJson = await client.callTool({
        name: "taste_export_tokens",
        arguments: { project_dir: projectDir, format: "tokens", refresh: "cache" },
      });
      const parsedTokens = JSON.parse(exportJson.content[0].text);
      assert.ok(parsedTokens.color.ground.$value);
    } finally {
      await client.close();
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
