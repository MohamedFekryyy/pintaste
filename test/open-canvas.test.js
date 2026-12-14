import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import { loadConfig } from "../dist/config.js";
import {
  canvasOpenCommand,
  decideCanvasOpen,
  openCanvasIfWanted,
  parseOpenMode,
} from "../dist/taste/open.js";
import { syncPinterestSource } from "../dist/taste/sync.js";

function recordingSpawn() {
  const calls = [];
  const spawnImpl = (command, args, options) => {
    calls.push({ command, args, options });
    return { on() {}, unref() {} };
  };
  return { calls, spawnImpl };
}

const desktop = { env: {}, platform: "darwin" };

test("PINTASTE_OPEN parses to auto, always, or never", () => {
  assert.equal(parseOpenMode(undefined), "auto");
  assert.equal(parseOpenMode(""), "auto");
  assert.equal(parseOpenMode("sometimes"), "auto");
  assert.equal(parseOpenMode(" Always "), "always");
  assert.equal(parseOpenMode("NEVER"), "never");
  assert.equal(loadConfig({}).openMode, "auto");
  assert.equal(loadConfig({ PINTASTE_OPEN: "never" }).openMode, "never");
});

test("Each platform gets an opener that needs no shell", () => {
  assert.deepEqual(canvasOpenCommand("/t/index.html", "darwin"), { command: "open", args: ["/t/index.html"] });
  assert.deepEqual(canvasOpenCommand("/t/index.html", "linux"), { command: "xdg-open", args: ["/t/index.html"] });
  assert.deepEqual(canvasOpenCommand("C:\\t\\index.html", "win32"), {
    command: "explorer.exe",
    args: ["C:\\t\\index.html"],
  });
});

test("auto opens only a newly created canvas where a desktop browser is reachable", () => {
  const auto = (created, extra = {}) => decideCanvasOpen(created, { mode: "auto", ...desktop, ...extra });

  assert.equal(auto(true).opened, true);
  assert.equal(auto(false).opened, false);
  assert.match(auto(false).reason, /already existed/);

  assert.match(auto(true, { remote: true }).reason, /remote HTTP/);
  assert.match(auto(true, { env: { CI: "true" } }).reason, /CI/);
  assert.match(auto(true, { env: { NODE_TEST_CONTEXT: "child-v8" } }).reason, /test runner/);
  assert.match(auto(true, { env: { SSH_CONNECTION: "10.0.0.1 22" } }).reason, /SSH/);
  assert.match(auto(true, { platform: "linux" }).reason, /display/);
  assert.equal(auto(true, { platform: "linux", env: { WAYLAND_DISPLAY: "wayland-0" } }).opened, true);

  for (const blocked of [{ remote: true }, { env: { CI: "1" } }, { platform: "linux" }]) {
    assert.equal(auto(true, blocked).opened, false);
  }
});

test("always opens existing canvases and never opens nothing", () => {
  assert.equal(decideCanvasOpen(false, { mode: "always", ...desktop }).opened, true);
  assert.equal(decideCanvasOpen(false, { mode: "always", env: { CI: "1" }, platform: "linux" }).opened, true);
  assert.equal(decideCanvasOpen(true, { mode: "never", ...desktop }).opened, false);
});

test("openCanvasIfWanted spawns a detached opener and never throws", () => {
  const { calls, spawnImpl } = recordingSpawn();

  assert.deepEqual(openCanvasIfWanted("/t/index.html", true, undefined), {
    opened: false,
    reason: "not requested",
  });
  assert.equal(calls.length, 0);

  const opened = openCanvasIfWanted("/t/index.html", true, { mode: "auto", ...desktop, spawnImpl });
  assert.equal(opened.opened, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, "open");
  assert.deepEqual(calls[0].args, ["/t/index.html"]);
  assert.equal(calls[0].options.detached, true);
  assert.equal(calls[0].options.stdio, "ignore");

  const failed = openCanvasIfWanted("/t/index.html", true, {
    mode: "auto",
    ...desktop,
    spawnImpl: () => {
      throw new Error("spawn EACCES");
    },
  });
  assert.equal(failed.opened, false);
  assert.match(failed.reason, /could not start open: spawn EACCES/);
});

test("Sync opens the canvas on first creation only, unless the mode says otherwise", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-open-"));
  try {
    const config = loadConfig({ PINTASTE_HOME: join(tmp, "ph") });
    const png = await sharp({
      create: { width: 240, height: 240, channels: 3, background: { r: 228, g: 224, b: 218 } },
    })
      .png()
      .toBuffer();
    const fetchImpl = async (url) =>
      String(url).includes("i.pinimg.com")
        ? new Response(png, { status: 200 })
        : new Response(
            '<?xml version="1.0"?><rss><channel><title>Open Board</title><item><title>Wall</title>' +
              "<link>https://www.pinterest.com/pin/901/</link>" +
              '<description>&lt;img src="https://i.pinimg.com/236x/aa/bb/901.jpg"&gt;</description></item></channel></rss>',
            { status: 200 },
          );
    const source = "https://www.pinterest.com/studio/open-board/";
    const { calls, spawnImpl } = recordingSpawn();
    // boardServer: false opens the board file itself; the shared board server has its own test.
    const auto = { mode: "auto", ...desktop, spawnImpl, boardServer: false };

    const first = await syncPinterestSource(source, { config, fetchImpl, open: auto });
    assert.equal(first.canvasCreated, true);
    assert.equal(first.canvasOpen.opened, true);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].args, [first.canvasPath]);

    const second = await syncPinterestSource(source, { config, fetchImpl, open: auto });
    assert.equal(second.canvasCreated, false);
    assert.equal(second.canvasOpen.opened, false);
    assert.equal(calls.length, 1);

    const always = await syncPinterestSource(source, { config, fetchImpl, open: { ...auto, mode: "always" } });
    assert.equal(always.canvasOpen.opened, true);
    assert.equal(calls.length, 2);

    const unrequested = await syncPinterestSource(source, { config, fetchImpl });
    assert.deepEqual(unrequested.canvasOpen, { opened: false, reason: "not requested" });
    assert.equal(calls.length, 2);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
