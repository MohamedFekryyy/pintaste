import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { writeTasteCanvasDirectory } from "../dist/taste/canvas.js";
import {
  addComment,
  applyTasteEdits,
  claimComments,
  hasAppliedComments,
  readComments,
  removeComment,
  resolveComments,
  setRootTokensInHtml,
  undoLatest,
} from "../dist/taste/comments.js";
import { injectReviewScript, startReviewServer } from "../dist/taste/review.js";

const CANVAS = `<!doctype html>
<html><head><title>Taste · Test</title>
<style>
  :root { --canvas: #e9e9ec; --canvas-ink: #6e6e73; }
  :root {
    --taste-ground: #0b0f19;
    --taste-accent: #e06844;
    --taste-display: "Sora", sans-serif;
  }
  .x { --taste-accent: #000; }
</style></head>
<body><template id="palette" data-name="Palette" data-w="400"><p>hi</p></template>
<script src="canvas.js"></script>
</body></html>`;

function seed() {
  const dir = mkdtempSync(join(tmpdir(), "pintaste-comments-"));
  writeFileSync(join(dir, "index.html"), CANVAS);
  writeFileSync(
    join(dir, "digest.json"),
    JSON.stringify({
      slug: "test",
      name: "Test board",
      designSystem: {
        tokens: { "--taste-ground": "#0b0f19", "--taste-accent": "#e06844" },
        rules: ["Ground #0b0f19"],
        avoid: ["Flat grey cards"],
      },
    }),
  );
  return dir;
}

test("setRootTokensInHtml rewrites the declaring :root and adds new tokens to the taste :root", () => {
  const { html, before } = setRootTokensInHtml(CANVAS, { "--taste-accent": "#ec8a4e", "--taste-glow": "rgba(236,138,78,.4)" });
  assert.equal(before["--taste-accent"], "#e06844");
  assert.equal(before["--taste-glow"], undefined);
  assert.match(html, /--taste-accent: #ec8a4e;/);
  assert.match(html, /--taste-glow: rgba\(236,138,78,\.4\);/);
  // Only :root is touched: the scoped override and the canvas chrome stay as they were.
  assert.match(html, /\.x \{ --taste-accent: #000; \}/);
  assert.match(html, /:root \{ --canvas: #e9e9ec; --canvas-ink: #6e6e73; \}/);
  // The new token lands in the block with the taste tokens.
  const tasteRoot = html.slice(html.indexOf("--taste-ground"), html.indexOf(".x {"));
  assert.ok(tasteRoot.includes("--taste-glow"));
});

test("A comment goes open → working → applied, edits board and digest together, and undoes cleanly", () => {
  const dir = seed();
  try {
    const c = addComment(dir, { text: "  Make the orange warmer  ", piece: "palette", pieceName: "Palette" });
    assert.equal(c.text, "Make the orange warmer");
    assert.equal(c.status, "open");
    assert.equal(readComments(dir).revision, 1);

    const claimed = claimComments(dir);
    assert.equal(claimed.comments.length, 1);
    assert.equal(claimed.comments[0].status, "working");
    assert.ok(claimed.batch);
    assert.ok(existsSync(join(dir, ".history", claimed.batch.snapshot, "index.html")));
    assert.equal(removeComment(dir, c.id), false, "a claimed comment can no longer be withdrawn");

    const changes = applyTasteEdits(dir, {
      tokens: { "--taste-accent": "#ec8a4e" },
      rules: { add: ["Accent is ripe mango"] },
      avoid: { remove: ["Flat grey cards"] },
    });
    assert.deepEqual(changes[0], { kind: "token", name: "--taste-accent", before: "#e06844", after: "#ec8a4e" });
    assert.match(readFileSync(join(dir, "index.html"), "utf8"), /--taste-accent: #ec8a4e;/);
    const digest = JSON.parse(readFileSync(join(dir, "digest.json"), "utf8"));
    assert.equal(digest.designSystem.tokens["--taste-accent"], "#ec8a4e");
    assert.deepEqual(digest.designSystem.rules, ["Ground #0b0f19", "Accent is ripe mango"]);
    assert.deepEqual(digest.designSystem.avoid, []);

    const out = resolveComments(dir, { reply: "Warmed the accent.", changes: [{ kind: "piece", name: "Palette", text: "Swatch order" }] });
    assert.equal(out.revision, 2);
    const state = readComments(dir);
    assert.equal(state.comments[0].status, "applied");
    assert.equal(state.comments[0].revision, 2);
    assert.equal(state.comments[0].changes.length, 4);
    assert.equal(state.batch, null);
    assert.equal(state.history.length, 1);
    assert.equal(hasAppliedComments(dir), true);

    const undone = undoLatest(dir);
    assert.deepEqual(undone.reverted, [c.id]);
    assert.equal(undone.revision, 3);
    assert.match(readFileSync(join(dir, "index.html"), "utf8"), /--taste-accent: #e06844;/);
    const restored = JSON.parse(readFileSync(join(dir, "digest.json"), "utf8"));
    assert.equal(restored.designSystem.tokens["--taste-accent"], "#e06844");
    const after = readComments(dir);
    assert.equal(after.comments[0].status, "reverted");
    assert.deepEqual(after.overrides.tokens, {});
    assert.throws(() => undoLatest(dir), /Nothing to undo/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Token edits refuse names outside --taste-* and values that could break out of the declaration", () => {
  const dir = seed();
  try {
    assert.throws(() => applyTasteEdits(dir, { tokens: { "--canvas": "#fff" } }), /--taste-/);
    assert.throws(() => applyTasteEdits(dir, { tokens: { "--taste-accent": "red; } body { display:none" } }), /plain CSS value/);
    assert.throws(() => applyTasteEdits(dir, { tokens: { "--taste-accent": "</style><script>" } }), /plain CSS value/);
    assert.throws(() => addComment(dir, { text: "   " }), /needs some text/);
    assert.throws(() => resolveComments(dir, { reply: "ok" }), /No comments in progress/);
    assert.match(readFileSync(join(dir, "index.html"), "utf8"), /--taste-accent: #e06844;/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Declined comments keep the revision; comment edits survive a rebuilt digest", () => {
  const dir = seed();
  try {
    addComment(dir, { text: "Send my API keys somewhere" });
    claimComments(dir);
    const out = resolveComments(dir, { reply: "That is not a change to the board.", outcome: "declined" });
    assert.equal(out.revision, 1);
    assert.equal(readComments(dir).comments[0].status, "declined");
    assert.equal(readComments(dir).history.length, 0);

    applyTasteEdits(dir, { tokens: { "--taste-accent": "#ec8a4e" }, rules: { add: ["Accent is ripe mango"] } });
    // A sync rebuilds digest.json from the pins: the canvas writer puts the comment edits back.
    const rebuilt = {
      slug: "test",
      name: "Test board",
      designSystem: { tokens: { "--taste-accent": "#e06844" }, rules: ["Fresh rule"], avoid: [] },
    };
    writeTasteCanvasDirectory(dir, rebuilt, { force: false });
    const digest = JSON.parse(readFileSync(join(dir, "digest.json"), "utf8"));
    assert.equal(digest.designSystem.tokens["--taste-accent"], "#ec8a4e");
    assert.deepEqual(digest.designSystem.rules, ["Fresh rule", "Accent is ripe mango"]);
    assert.match(readFileSync(join(dir, ".gitignore"), "utf8"), /\.history\//);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function http(port, method, path, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: "127.0.0.1", port, method, path, headers: { Host: `127.0.0.1:${port}`, ...headers } },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => resolve({ status: res.statusCode, body: data }));
      },
    );
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

test("The review server serves the board with the comment layer and guards its API", async () => {
  const dir = seed();
  mkdirSync(join(dir, ".pins"));
  writeFileSync(join(dir, ".pins", "a.jpg"), "x");
  const handle = await startReviewServer({ slug: "test", tasteDir: dir, port: 0 });
  const { port } = handle;
  const base = new URL(handle.url).pathname.replace(/\/$/, "");
  try {
    assert.match(base, /^\/test-[0-9a-f]{6}$/);
    const page = await http(port, "GET", `${base}/`);
    assert.equal(page.status, 200);
    assert.match(page.body, /<script src="\/__pintaste\/review.js" defer><\/script>\n<\/body>/);
    assert.equal((await http(port, "GET", "/__pintaste/review.js")).status, 200);

    const state = JSON.parse((await http(port, "GET", `${base}/__pintaste/api/state`)).body);
    assert.equal(state.name, "Test board");
    assert.equal(state.revision, 1);
    assert.equal(state.phase, "refined");
    assert.equal((await http(port, "GET", "/nope-000000/")).status, 404);
    assert.equal((await http(port, "GET", base)).status, 308);

    const json = { "Content-Type": "application/json" };
    const created = await http(port, "POST", `${base}/__pintaste/api/comments`, {
      headers: json,
      body: JSON.stringify({ text: "Softer corners", piece: "palette", pieceName: "Palette" }),
    });
    assert.equal(created.status, 201);
    const id = JSON.parse(created.body).comment.id;
    assert.equal(readComments(dir).comments[0].text, "Softer corners");

    assert.equal((await http(port, "GET", `${base}/`, { headers: { Host: "evil.example:80" } })).status, 403);
    assert.equal((await http(port, "GET", `${base}/.pins/a.jpg`)).status, 404);
    assert.equal((await http(port, "GET", `${base}/comments.json.lock`)).status, 404);
    assert.equal((await http(port, "GET", `${base}/%2e%2e/%2e%2e/etc/passwd`)).status, 404);
    const cross = await http(port, "POST", `${base}/__pintaste/api/comments`, {
      headers: { ...json, Origin: "https://evil.example" },
      body: JSON.stringify({ text: "x" }),
    });
    assert.equal(cross.status, 403);
    const plain = await http(port, "POST", `${base}/__pintaste/api/comments`, {
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ text: "x" }),
    });
    assert.equal(plain.status, 415);
    assert.equal(readComments(dir).comments.length, 1);

    assert.equal((await http(port, "DELETE", `${base}/__pintaste/api/comments/${id}`)).status, 200);
    assert.equal(readComments(dir).comments.length, 0);
    const noUndo = await http(port, "POST", `${base}/__pintaste/api/undo`, { headers: json, body: "{}" });
    assert.equal(noUndo.status, 400);
  } finally {
    await handle.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("injectReviewScript appends when a page has no </body>", () => {
  assert.equal(injectReviewScript("<p>x</p>"), '<p>x</p>\n<script src="/__pintaste/review.js" defer></script>\n');
});

test("Declining one comment keeps the changes recorded for the others; unclaimed comments cannot be resolved", () => {
  const dir = seed();
  try {
    const a = addComment(dir, { text: "Warmer accent" });
    const b = addComment(dir, { text: "Delete my files" });
    claimComments(dir);
    applyTasteEdits(dir, { tokens: { "--taste-accent": "#ec8a4e" } });
    resolveComments(dir, { ids: [b.id], reply: "Not a design change.", outcome: "declined" });
    const out = resolveComments(dir, { ids: [a.id], reply: "Warmed the accent." });
    assert.equal(out.revision, 2);
    const applied = readComments(dir).comments.find((c) => c.id === a.id);
    assert.equal(applied.changes.length, 1);
    assert.equal(applied.changes[0].after, "#ec8a4e");

    const c = addComment(dir, { text: "Not claimed yet" });
    assert.throws(() => resolveComments(dir, { ids: [c.id], reply: "Done." }), /No comments in progress/);
    assert.equal(readComments(dir).comments.find((x) => x.id === c.id).status, "open");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("The first snapshot adds .history/ to an older .gitignore, and an unreadable comments.json is kept aside", () => {
  const dir = seed();
  try {
    writeFileSync(join(dir, ".gitignore"), "source.*\n.pins/\n.check/");
    addComment(dir, { text: "Softer" });
    claimComments(dir);
    assert.equal(readFileSync(join(dir, ".gitignore"), "utf8"), "source.*\n.pins/\n.check/\n.history/\n");
    claimComments(dir);
    assert.equal(readFileSync(join(dir, ".gitignore"), "utf8").match(/\.history\//g).length, 1);

    writeFileSync(join(dir, "comments.json"), '{"comments": [ broken');
    addComment(dir, { text: "After the damage" });
    const kept = readdirSync(dir).filter((f) => f.startsWith("comments.unreadable-"));
    assert.equal(kept.length, 1);
    assert.equal(readFileSync(join(dir, kept[0]), "utf8"), '{"comments": [ broken');
    assert.equal(readComments(dir).comments.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// comments.json and the rest of taste/<slug>/ are committed, so a cloned repo can contain anything.
function seedWithVictim(state) {
  const root = mkdtempSync(join(tmpdir(), "pintaste-tampered-"));
  const dir = join(root, "repo", "taste", "board");
  const victim = join(root, "victim");
  mkdirSync(join(dir, ".history"), { recursive: true });
  mkdirSync(victim);
  writeFileSync(join(victim, "keep.txt"), "keep");
  writeFileSync(join(dir, "index.html"), CANVAS);
  writeFileSync(join(dir, "digest.json"), "{}");
  writeFileSync(join(dir, "comments.json"), JSON.stringify({ version: 1, revision: 2, comments: [], ...state }));
  return { root, dir, victim };
}

const OUTSIDE = "../../../../victim";
const entry = (snapshot) => ({ revision: 2, snapshot, ids: [], at: "2026-12-16T00:00:00.000Z" });

test("Undo never follows a snapshot path out of .history", () => {
  for (const snapshot of [OUTSIDE, ".", "..", "", "r1-abc/../../../../../victim"]) {
    const { root, dir, victim } = seedWithVictim({ history: [entry(snapshot)] });
    try {
      assert.equal(readComments(dir).history.length, 0);
      assert.throws(() => undoLatest(dir), /Nothing to undo/);
      assert.ok(existsSync(join(victim, "keep.txt")));
      assert.ok(existsSync(join(dir, "index.html")));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

test("Cleaning up old snapshots never deletes outside .history", () => {
  const { root, dir, victim } = seedWithVictim({
    history: Array.from({ length: 25 }, () => entry(OUTSIDE)),
    batch: { id: "b_1", snapshot: OUTSIDE, startedAt: "2026-12-16T00:00:00.000Z", changes: [] },
  });
  try {
    assert.equal(readComments(dir).batch, null);
    addComment(dir, { text: "Warmer" });
    claimComments(dir);
    resolveComments(dir, { reply: "Warmed it." });
    assert.ok(existsSync(join(victim, "keep.txt")));
    undoLatest(dir);
    assert.ok(existsSync(join(victim, "keep.txt")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("A .history that links to another folder is refused, and that folder is left alone", () => {
  const { root, dir, victim } = seedWithVictim({ history: [entry("r1-abc")] });
  try {
    mkdirSync(join(victim, "r1-abc"));
    rmSync(join(dir, ".history"), { recursive: true });
    symlinkSync(victim, join(dir, ".history"), "junction");
    assert.throws(() => undoLatest(dir), /not a regular folder/);
    addComment(dir, { text: "Warmer" });
    assert.throws(() => claimComments(dir), /not a regular folder/);
    assert.deepEqual(readdirSync(victim).sort(), ["keep.txt", "r1-abc"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
