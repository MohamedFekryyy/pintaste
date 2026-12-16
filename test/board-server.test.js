import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import { loadConfig } from "../dist/config.js";
import { ACTIVITY_FILE, clearActivity, finishSync, readActivity, setActivity } from "../dist/taste/activity.js";
import { boardUrl, ensureBoardServer, openBoardIfWanted } from "../dist/taste/board-client.js";
import { readBoardServerState, runBoardServer } from "../dist/taste/board-server.js";
import { addComment, claimComments } from "../dist/taste/comments.js";
import { boardId, boardPhase, boardState, isBoardFolder } from "../dist/taste/review.js";
import { syncPinterestSource } from "../dist/taste/sync.js";

const STARTER = "<!doctype html><html><head><style>:root{--taste-ground:#fff}</style></head><body><!--\nStatus:   starter (auto-synthesized)\n--></body></html>";
const REFINED = "<!doctype html><html><head><style>:root{--taste-ground:#fff}</style></head><body><!--\nFeels: calm\n--></body></html>";

function board(html) {
  const dir = mkdtempSync(join(tmpdir(), "pintaste-board-"));
  if (html) writeFileSync(join(dir, "index.html"), html);
  writeFileSync(join(dir, "digest.json"), JSON.stringify({ slug: "logo", name: "Logo", pinCount: 13, sampledCount: 13 }));
  return dir;
}

function http(port, method, path, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: "127.0.0.1", port, method, path, headers: { Host: `127.0.0.1:${port}`, ...headers } },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => resolve({ status: res.statusCode, body: data, headers: res.headers }));
      },
    );
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

test("A board's phase says what is happening, most urgent first", () => {
  const idle = { current: null, last: null };
  const act = (kind) => ({ current: { kind, startedAt: "", updatedAt: "" }, last: null });
  const phase = (o) => boardPhase({ canvasExists: true, starter: false, working: false, activity: idle, ...o });

  assert.equal(phase({ canvasExists: false, activity: act("reading") }), "reading");
  assert.equal(phase({ canvasExists: false }), "waiting");
  assert.equal(phase({ activity: act("updating"), working: true }), "updating");
  assert.equal(phase({ working: true, starter: true, activity: act("refining") }), "applying");
  assert.equal(phase({ starter: true, activity: act("refining") }), "refining");
  assert.equal(phase({ starter: false, activity: act("refining") }), "refined");
  assert.equal(phase({ starter: true }), "draft");
  assert.equal(phase({}), "refined");
});

test("Activity is recorded step by step, finished with what changed, and expires when a writer dies", () => {
  const dir = board(STARTER);
  try {
    writeFileSync(join(dir, ".gitignore"), "source.*\n");
    setActivity(dir, "updating", { step: "download", pinCount: 14 });
    setActivity(dir, "updating", { step: "measure" });
    const mid = readActivity(dir);
    assert.equal(mid.current.kind, "updating");
    assert.equal(mid.current.step, "measure");
    assert.equal(mid.current.pinCount, 14);
    assert.match(readFileSync(join(dir, ".gitignore"), "utf8"), /^\.activity\.json$/m);

    finishSync(dir, { kind: "updated", newPins: 1, pinCount: 14 });
    const done = readActivity(dir);
    assert.equal(done.current, null);
    assert.equal(done.last.newPins, 1);

    setActivity(dir, "refining");
    clearActivity(dir, "updating"); // a different kind: left alone
    assert.equal(readActivity(dir).current.kind, "refining");
    assert.equal(readActivity(dir, Date.now() + 31 * 60_000).current, null);
    clearActivity(dir, "refining");
    assert.equal(readActivity(dir).current, null);
    assert.equal(readActivity(dir).last.kind, "updated");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Board state reports draft, refining, applying and refined from the files", () => {
  const dir = board(STARTER);
  try {
    assert.equal(boardState("logo", dir).phase, "draft");
    assert.equal(boardState("logo", dir).pinCount, 13);
    setActivity(dir, "refining");
    assert.equal(boardState("logo", dir).phase, "refining");
    addComment(dir, { text: "Softer controls", piece: "controls" });
    claimComments(dir);
    const applying = boardState("logo", dir);
    assert.equal(applying.phase, "applying");
    assert.equal(applying.applying, 1);
    writeFileSync(join(dir, "index.html"), REFINED);
    rmSync(join(dir, "comments.json"));
    assert.equal(boardState("logo", dir).phase, "refined");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("One server serves many boards, shows the reading page before a board exists, and guards registration", async () => {
  const home = mkdtempSync(join(tmpdir(), "pintaste-home-"));
  const a = board(STARTER);
  const reading = mkdtempSync(join(tmpdir(), "pintaste-reading-"));
  const running = await runBoardServer({ home, port: 0, idleMs: 60_000 });
  const { port, token } = running;
  const auth = { Authorization: `Bearer ${token}` };
  const json = { "Content-Type": "application/json", ...auth };
  try {
    assert.deepEqual(readBoardServerState(home).port, port);
    const hello = JSON.parse((await http(port, "GET", "/__pintaste/api/hello")).body);
    assert.equal(hello.app, "pintaste-board");

    const reg = async (slug, tasteDir, extra = {}) =>
      http(port, "POST", "/__pintaste/api/boards", { headers: { ...json, ...extra }, body: JSON.stringify({ slug, tasteDir }) });

    const ra = JSON.parse((await reg("logo", a)).body);
    assert.equal(ra.id, boardId("logo", a));
    const page = await http(port, "GET", ra.path);
    assert.equal(page.status, 200);
    assert.match(page.body, /\/__pintaste\/review\.js/);
    assert.equal(JSON.parse((await http(port, "GET", `${ra.path}__pintaste/api/state`)).body).phase, "draft");

    // A first sync in progress: only .activity.json exists, and the page follows it.
    assert.equal((await reg("fresh", reading)).status, 400);
    setActivity(reading, "reading", { step: "download", pinCount: 9 });
    const rb = JSON.parse((await reg("fresh", reading)).body);
    const placeholder = await http(port, "GET", rb.path);
    assert.match(placeholder.body, /\/__pintaste\/reading\.js/);
    const st = JSON.parse((await http(port, "GET", `${rb.path}__pintaste/api/state`)).body);
    assert.equal(st.phase, "reading");
    assert.equal(st.pinCount, 9);
    assert.equal((await http(port, "GET", `${rb.path}.activity.json`)).status, 404);
    assert.equal((await http(port, "GET", "/__pintaste/reading.js")).status, 200);

    assert.equal((await reg("x", "relative/path")).status, 400);
    assert.equal((await reg("x", a, { Origin: "https://evil.example" })).status, 403);
    assert.equal(
      (await http(port, "POST", "/__pintaste/api/boards", {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: "x", tasteDir: a }),
      })).status,
      401,
    );
    const plain = await http(port, "POST", "/__pintaste/api/boards", {
      headers: { "Content-Type": "text/plain", ...auth },
      body: JSON.stringify({ slug: "x", tasteDir: a }),
    });
    assert.equal(plain.status, 415);
    assert.equal((await http(port, "GET", "/__pintaste/api/hello", { headers: { Host: "evil.example" } })).status, 403);
  } finally {
    await running.close();
    assert.equal(existsSync(join(home, "board-server.json")), false);
    for (const d of [home, a, reading]) rmSync(d, { recursive: true, force: true });
  }
});

test("A board server stops by itself when nobody has looked for a while", async () => {
  const home = mkdtempSync(join(tmpdir(), "pintaste-home-"));
  try {
    const running = await runBoardServer({ home, port: 0, idleMs: 300 });
    await running.closed;
    assert.equal(readBoardServerState(home), null);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("ensureBoardServer starts one background server, reuses it, and boards open on it", async () => {
  const home = mkdtempSync(join(tmpdir(), "pintaste-home-"));
  const dir = board(STARTER);
  try {
    const port = await ensureBoardServer({ home, preferredPort: 0, idleMs: 20_000 });
    assert.equal(await ensureBoardServer({ home, preferredPort: 0 }), port);
    const url = await boardUrl({ home, slug: "logo", tasteDir: dir });
    assert.equal(url, `http://127.0.0.1:${port}/${boardId("logo", dir)}/`);

    const calls = [];
    const spawnImpl = (command, args) => (calls.push({ command, args }), { on() {}, unref() {} });
    const opened = await openBoardIfWanted({
      home,
      slug: "logo",
      tasteDir: dir,
      created: true,
      policy: { mode: "always", platform: "darwin", env: {}, spawnImpl },
    });
    assert.equal(opened.opened, true);
    assert.equal(opened.url, url);
    assert.deepEqual(calls[0].args, [url]);

    const off = await openBoardIfWanted({
      home,
      slug: "logo",
      tasteDir: dir,
      created: true,
      policy: { mode: "always", platform: "darwin", env: {}, spawnImpl, boardServer: false },
    });
    assert.equal(off.url, undefined);
    assert.deepEqual(calls[1].args, [join(dir, "index.html")]);

    // Stop the background server the test started.
    const state = readBoardServerState(home);
    await fetch(`http://127.0.0.1:${port}/__pintaste/api/shutdown`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(state?.token ? { Authorization: `Bearer ${state.token}` } : {}),
      },
      body: "{}",
    });
    for (let i = 0; i < 30 && readBoardServerState(home); i++) await new Promise((r) => setTimeout(r, 50));
    assert.equal(readBoardServerState(home), null);
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

test("A sync records reading, then created, and an update counts the new pins", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-sync-activity-"));
  try {
    const config = loadConfig({ PINTASTE_HOME: join(tmp, "ph") });
    const png = await sharp({ create: { width: 200, height: 200, channels: 3, background: { r: 230, g: 226, b: 220 } } })
      .png()
      .toBuffer();
    let ids = ["901"];
    const fetchImpl = async (url) =>
      String(url).includes("i.pinimg.com")
        ? new Response(png, { status: 200 })
        : new Response(
            `<?xml version="1.0"?><rss><channel><title>Logo</title>${ids
              .map(
                (id) =>
                  `<item><title>P${id}</title><link>https://www.pinterest.com/pin/${id}/</link><description>&lt;img src="https://i.pinimg.com/236x/aa/bb/${id}.jpg"&gt;</description></item>`,
              )
              .join("")}</channel></rss>`,
            { status: 200 },
          );
    const source = "https://www.pinterest.com/studio/logo/";
    const first = await syncPinterestSource(source, { config, fetchImpl });
    assert.ok(isBoardFolder(first.tasteDir));
    const created = readActivity(first.tasteDir);
    assert.equal(created.current, null);
    assert.equal(created.last.kind, "created");
    assert.match(readFileSync(join(first.tasteDir, ".gitignore"), "utf8"), new RegExp(`^${ACTIVITY_FILE.replace(".", "\\.")}$`, "m"));

    ids = ["902", "901"];
    const second = await syncPinterestSource(source, { config, fetchImpl });
    const updated = readActivity(second.tasteDir);
    assert.equal(updated.last.kind, "updated");
    assert.equal(updated.last.newPins, 1);
    assert.equal(boardState(second.slug, second.tasteDir).phase, "draft");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
