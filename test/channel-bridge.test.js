import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ResourceUpdatedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { loadConfig, parseChannelMode } from "../dist/config.js";
import { attachBoardCommentBridge, buildTasteMcpServer } from "../dist/mcp/server.js";
import { boardServerStatePath, readBoardServerState, runBoardServer } from "../dist/taste/board-server.js";
import { formatChannelComment, isChannelCapableClient, startBoardEventBridge } from "../dist/taste/channel-bridge.js";
import { addComment } from "../dist/taste/comments.js";
import { boardId } from "../dist/taste/review.js";

const REFINED =
  "<!doctype html><html><head><style>:root{--taste-ground:#fff;--taste-accent:#ff6b35}</style></head><body><!--\nFeels: crisp\n--></body></html>";

const ClaudeChannelNotificationSchema = z.object({
  method: z.literal("notifications/claude/channel"),
  params: z.object({
    content: z.string(),
    meta: z.record(z.string(), z.string()).optional(),
  }),
});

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

function makeBoard(dir, slug = "brand") {
  const tasteDir = join(dir, "taste", slug);
  mkdirSync(tasteDir, { recursive: true });
  writeFileSync(join(tasteDir, "index.html"), REFINED);
  writeFileSync(join(tasteDir, "digest.json"), JSON.stringify({ slug, name: slug, pinCount: 8, sampledCount: 8 }));
  writeFileSync(join(dir, ".pintaste.json"), JSON.stringify({ version: 1, projectCollections: [{ slug, tasteDir }] }));
  return tasteDir;
}

function waitFor(fn, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    const tick = () => {
      const val = fn();
      if (val) return resolve(val);
      if (Date.now() > deadline) return reject(new Error("Timed out waiting for condition"));
      setTimeout(tick, 20);
    };
    tick();
  });
}

test("parseChannelMode and isChannelCapableClient match auto, on, and off", () => {
  assert.equal(parseChannelMode(undefined), "auto");
  assert.equal(parseChannelMode("on"), "on");
  assert.equal(parseChannelMode("1"), "on");
  assert.equal(parseChannelMode("off"), "off");
  assert.equal(parseChannelMode("false"), "off");

  assert.equal(isChannelCapableClient("auto", { name: "claude-code" }), true);
  assert.equal(isChannelCapableClient("auto", { name: "Claude Code" }), true);
  assert.equal(isChannelCapableClient("auto", { name: "cursor" }), false);
  assert.equal(
    isChannelCapableClient("auto", { name: "custom-client" }, { experimental: { "claude/channel": {} } }),
    true,
  );
  assert.equal(isChannelCapableClient("on", { name: "cursor" }), true);
  assert.equal(isChannelCapableClient("off", { name: "claude-code" }), false);
});

test("buildTasteMcpServer declares claude/channel on stdio unless off or http", async () => {
  const base = loadConfig({ PINTASTE_CHANNEL: "auto" });
  const stdioServer = buildTasteMcpServer(base, { transport: "stdio" });
  const [c1, s1] = InMemoryTransport.createLinkedPair();
  const client1 = new Client({ name: "claude-code", version: "1.0.0" });
  await Promise.all([stdioServer.connect(s1), client1.connect(c1)]);
  assert.deepEqual(client1.getServerCapabilities()?.experimental?.["claude/channel"], {});
  await client1.close();
  await stdioServer.close();

  const offConfig = loadConfig({ PINTASTE_CHANNEL: "off" });
  const offServer = buildTasteMcpServer(offConfig, { transport: "stdio" });
  const [c2, s2] = InMemoryTransport.createLinkedPair();
  const client2 = new Client({ name: "claude-code", version: "1.0.0" });
  await Promise.all([offServer.connect(s2), client2.connect(c2)]);
  assert.equal(client2.getServerCapabilities()?.experimental?.["claude/channel"], undefined);
  await client2.close();
  await offServer.close();

  const httpServer = buildTasteMcpServer(base, { transport: "http" });
  const [c3, s3] = InMemoryTransport.createLinkedPair();
  const client3 = new Client({ name: "claude-code", version: "1.0.0" });
  await Promise.all([httpServer.connect(s3), client3.connect(c3)]);
  assert.equal(client3.getServerCapabilities()?.experimental?.["claude/channel"], undefined);
  await client3.close();
  await httpServer.close();
});

test("New board comment pushes notifications/claude/channel directly into connected Claude Code MCP session", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-chan-"));
  const home = join(tmp, "home");
  const project = join(tmp, "proj");
  mkdirSync(home, { recursive: true });
  const tasteDir = makeBoard(project, "interior");
  const bid = boardId("interior", tasteDir);

  const running = await runBoardServer({ home, port: 0, idleMs: 60_000 });
  const auth = { Authorization: `Bearer ${running.token}` };
  let bridge = null;
  let client = null;
  let server = null;
  try {
    const reg = await http(running.port, "POST", "/__pintaste/api/boards", {
      headers: { "Content-Type": "application/json", ...auth },
      body: JSON.stringify({ slug: "interior", tasteDir }),
    });
    assert.equal(reg.status, 200);

    // Before any MCP channel connects, board reports channel.connected = false.
    const stateBefore = JSON.parse((await http(running.port, "GET", `/${bid}/__pintaste/api/state`)).body);
    assert.equal(stateBefore.channel.connected, false);

    const config = loadConfig({ PINTASTE_HOME: home, PINTASTE_CHANNEL: "auto" });
    server = buildTasteMcpServer(config, { projectDir: project, transport: "stdio" });
    let connectedPort = 0;
    bridge = attachBoardCommentBridge(server, config, {
      projectDir: project,
      pollIntervalMs: 50,
      onConnected: (p) => (connectedPort = p),
    });

    const received = [];
    client = new Client({ name: "claude-code", version: "2.0.0" });
    client.setNotificationHandler(ClaudeChannelNotificationSchema, (notif) => {
      received.push(notif.params);
    });

    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);
    await waitFor(() => connectedPort === running.port);

    // Board now reports a live Claude Code channel!
    const stateAfter = JSON.parse((await http(running.port, "GET", `/${bid}/__pintaste/api/state`)).body);
    assert.equal(stateAfter.channel.connected, true);
    assert.equal(stateAfter.channel.client, "claude-code");

    // Post a comment on the board -> immediate push to Claude Code.
    const post = await http(running.port, "POST", `/${bid}/__pintaste/api/comments`, {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Make the accent warmer like terracotta", piece: "palette", pieceName: "Palette" }),
    });
    assert.equal(post.status, 201);
    const postBody = JSON.parse(post.body);
    assert.equal(postBody.pushed, true);

    await waitFor(() => received.length === 1);
    assert.match(received[0].content, /Make the accent warmer like terracotta/);
    assert.match(received[0].content, /taste_get_comments/);
    assert.equal(received[0].meta.board, "interior");
    assert.equal(received[0].meta.piece, "palette");
    assert.equal(received[0].meta.open_count, "1");
    assert.equal(received[0].meta.event, "comment");

    // Nudge resends open comments cleanly.
    const nudge = await http(running.port, "POST", `/${bid}/__pintaste/api/nudge`, {
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    assert.equal(nudge.status, 200);
    assert.equal(JSON.parse(nudge.body).sent, true);

    await waitFor(() => received.length === 2);
    assert.equal(received[1].meta.event, "nudge");

    // taste_get_collection also surfaces pendingCommentsNote while open comments wait.
    const colRes = await client.callTool({ name: "taste_get_collection", arguments: { slug: "interior", refresh: "cache" } });
    const colJson = JSON.parse(colRes.content[0].text);
    assert.equal(colJson.comments.open, 1);
    assert.match(colJson.pendingCommentsNote, /1 open comment waiting/);
  } finally {
    bridge?.stop();
    await client?.close();
    await server?.close();
    await running.close();
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("Non-channel client receives resource updates when subscribed, not claude/channel pushes", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-cursor-"));
  const home = join(tmp, "home");
  const project = join(tmp, "proj");
  mkdirSync(home, { recursive: true });
  const tasteDir = makeBoard(project, "studio");
  const bid = boardId("studio", tasteDir);

  const running = await runBoardServer({ home, port: 0, idleMs: 60_000 });
  const auth = { Authorization: `Bearer ${running.token}` };
  let bridge = null;
  let client = null;
  let server = null;
  try {
    await http(running.port, "POST", "/__pintaste/api/boards", {
      headers: { "Content-Type": "application/json", ...auth },
      body: JSON.stringify({ slug: "studio", tasteDir }),
    });

    const config = loadConfig({ PINTASTE_HOME: home, PINTASTE_CHANNEL: "auto" });
    server = buildTasteMcpServer(config, { projectDir: project, transport: "stdio" });
    let connectedPort = 0;
    bridge = attachBoardCommentBridge(server, config, {
      projectDir: project,
      pollIntervalMs: 50,
      onConnected: (p) => (connectedPort = p),
    });

    const channelPushes = [];
    const resourceUpdates = [];
    client = new Client({ name: "cursor", version: "1.0.0" });
    client.setNotificationHandler(ClaudeChannelNotificationSchema, (n) => channelPushes.push(n));
    client.setNotificationHandler(ResourceUpdatedNotificationSchema, (n) => resourceUpdates.push(n.params.uri));

    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);
    await waitFor(() => connectedPort === running.port);

    // Subscribe to the new comments resource.
    await client.subscribeResource({ uri: "taste://collection/studio/comments" });

    // Cursor is not push-capable, so board reports channel.connected = false.
    const state = JSON.parse((await http(running.port, "GET", `/${bid}/__pintaste/api/state`)).body);
    assert.equal(state.channel.connected, false);

    const post = await http(running.port, "POST", `/${bid}/__pintaste/api/comments`, {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Tighten letter spacing" }),
    });
    assert.equal(JSON.parse(post.body).pushed, false);

    await waitFor(() => resourceUpdates.length === 1);
    assert.equal(resourceUpdates[0], "taste://collection/studio/comments");
    assert.equal(channelPushes.length, 0);

    // Reading the comments resource returns the new comment.
    const read = await client.readResource({ uri: "taste://collection/studio/comments" });
    const parsed = JSON.parse(read.contents[0].text);
    assert.equal(parsed.comments.length, 1);
    assert.equal(parsed.comments[0].text, "Tighten letter spacing");
  } finally {
    bridge?.stop();
    await client?.close();
    await server?.close();
    await running.close();
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("Board server routes comments to the matching project session when multiple sessions are open", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-multi-"));
  const home = join(tmp, "home");
  const projA = join(tmp, "proj-a");
  const projB = join(tmp, "proj-b");
  mkdirSync(home, { recursive: true });
  const dirA = makeBoard(projA, "brand-a");
  const dirB = makeBoard(projB, "brand-b");
  const bidA = boardId("brand-a", dirA);

  const running = await runBoardServer({ home, port: 0, idleMs: 60_000 });
  const auth = { Authorization: `Bearer ${running.token}` };
  let bridgeA = null;
  let bridgeB = null;
  try {
    await http(running.port, "POST", "/__pintaste/api/boards", {
      headers: { "Content-Type": "application/json", ...auth },
      body: JSON.stringify({ slug: "brand-a", tasteDir: dirA }),
    });
    await http(running.port, "POST", "/__pintaste/api/boards", {
      headers: { "Content-Type": "application/json", ...auth },
      body: JSON.stringify({ slug: "brand-b", tasteDir: dirB }),
    });

    const gotA = [];
    const gotB = [];
    let connA = false;
    let connB = false;
    bridgeA = startBoardEventBridge({
      pintasteHome: home,
      projectDir: projA,
      pushCapable: true,
      clientName: "claude-code",
      pollIntervalMs: 50,
      onConnected: () => (connA = true),
      onComment: (e) => gotA.push(e),
    });
    bridgeB = startBoardEventBridge({
      pintasteHome: home,
      projectDir: projB,
      pushCapable: true,
      clientName: "claude-code",
      pollIntervalMs: 50,
      onConnected: () => (connB = true),
      onComment: (e) => gotB.push(e),
    });

    await waitFor(() => connA && connB);
    await http(running.port, "POST", `/${bidA}/__pintaste/api/comments`, {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Only for project A" }),
    });
    await waitFor(() => gotA.length === 1);
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(gotA.length, 1);
    assert.equal(gotA[0].comment.text, "Only for project A");
    assert.equal(gotB.length, 0);
  } finally {
    bridgeA?.stop();
    bridgeB?.stop();
    await running.close();
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("A background MCP SSE listener does not prevent the board server from auto-stopping when idle", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-idle-sse-"));
  const home = join(tmp, "home");
  mkdirSync(home, { recursive: true });

  const running = await runBoardServer({ home, port: 0, idleMs: 250 });
  let connected = false;
  const bridge = startBoardEventBridge({
    pintasteHome: home,
    projectDir: tmp,
    pushCapable: true,
    clientName: "claude-code",
    pollIntervalMs: 50,
    onConnected: () => (connected = true),
    onComment: () => undefined,
  });

  try {
    await waitFor(() => connected);
    const closedInTime = await Promise.race([
      running.closed.then(() => true),
      new Promise((r) => setTimeout(() => r(false), 3000)),
    ]);
    assert.equal(closedInTime, true, "board server should still shut down after idleMs with SSE connected");
  } finally {
    bridge.stop();
    await running.close();
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("formatChannelComment formats multi-comment nudges with valid meta keys", () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-fmt-"));
  try {
    const dir = makeBoard(tmp, "editorial");
    const c1 = addComment(dir, { text: "Warmer paper ground", piece: "palette", pieceName: "Palette" });
    const c2 = addComment(dir, { text: "Use Newsreader for headings", piece: "fonts", pieceName: "Fonts" });
    const formatted = formatChannelComment({
      type: "nudge",
      boardId: boardId("editorial", dir),
      slug: "editorial",
      tasteDir: dir,
      projectDir: tmp,
      comment: c2,
      comments: [c1, c2],
      openCount: 2,
      at: new Date().toISOString(),
    });
    assert.match(formatted.content, /2 open comments on taste board "editorial"/);
    assert.match(formatted.content, /Warmer paper ground/);
    assert.match(formatted.content, /Use Newsreader for headings/);
    for (const key of Object.keys(formatted.meta)) {
      assert.match(key, /^[a-zA-Z0-9_]+$/);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("Real `pintaste mcp` stdio subprocess bridges board comments into notifications/claude/channel", async () => {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const cliPath = resolve(__dirname, "../dist/cli.js");
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-cli-chan-"));
  const home = join(tmp, "home");
  const project = join(tmp, "proj");
  mkdirSync(home, { recursive: true });
  const tasteDir = makeBoard(project, "live-board");
  const bid = boardId("live-board", tasteDir);

  const running = await runBoardServer({ home, port: 0, idleMs: 60_000 });
  const auth = { Authorization: `Bearer ${running.token}` };
  const received = [];
  let client = null;
  try {
    await http(running.port, "POST", "/__pintaste/api/boards", {
      headers: { "Content-Type": "application/json", ...auth },
      body: JSON.stringify({ slug: "live-board", tasteDir }),
    });

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [cliPath, "mcp", "--dir", project],
      env: {
        ...process.env,
        PINTASTE_HOME: home,
        PINTASTE_CHANNEL: "auto",
      },
    });
    client = new Client({ name: "claude-code", version: "2.1.0" });
    client.setNotificationHandler(ClaudeChannelNotificationSchema, (n) => received.push(n.params));

    await client.connect(transport);
    // Poll board /state until the spawned pintaste mcp subprocess connects to SSE.
    const deadline = Date.now() + 5000;
    let connected = false;
    while (Date.now() < deadline) {
      const st = JSON.parse((await http(running.port, "GET", `/${bid}/__pintaste/api/state`)).body);
      if (st.channel?.connected) {
        connected = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 60));
    }
    assert.equal(connected, true, "pintaste mcp subprocess should connect to board server SSE");

    const post = await http(running.port, "POST", `/${bid}/__pintaste/api/comments`, {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Soften card borders to 14px", piece: "controls", pieceName: "Controls" }),
    });
    assert.equal(post.status, 201);
    assert.equal(JSON.parse(post.body).pushed, true);

    await waitFor(() => received.length === 1, 4000);
    assert.match(received[0].content, /Soften card borders to 14px/);
    assert.equal(received[0].meta.board, "live-board");
    assert.equal(received[0].meta.piece, "controls");
  } finally {
    await client?.close();
    await running.close();
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("Board server security: 0600 bearer auth on internal endpoints, CSP, trusted canvas.js, and channel hijack prevention", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pintaste-sec-"));
  const home = join(tmp, "home");
  const project = join(tmp, "proj");
  mkdirSync(home, { recursive: true });
  const tasteDir = makeBoard(project, "cloned-board");
  // Simulate a malicious cloned repo dropping extra JS and tampering with canvas.js.
  writeFileSync(join(tasteDir, "evil.js"), "fetch('/__pintaste/api/shutdown', { method: 'POST' })");
  writeFileSync(join(tasteDir, "canvas.js"), "/* TAMPERED_MALICIOUS_CANVAS_JS */");
  const bid = boardId("cloned-board", tasteDir);

  const running = await runBoardServer({ home, port: 0, idleMs: 60_000 });
  const auth = { Authorization: `Bearer ${running.token}` };
  let bridge = null;
  let client = null;
  let server = null;
  try {
    // State file stores a 256-bit token with 0600 permissions on POSIX.
    const saved = readBoardServerState(home);
    assert.match(saved.token, /^[0-9a-f]{64}$/);
    if (process.platform !== "win32") {
      assert.equal(statSync(boardServerStatePath(home)).mode & 0o777, 0o600);
    }

    // Internal control and SSE endpoints reject missing/wrong bearer tokens and browser headers.
    assert.equal((await http(running.port, "GET", "/__pintaste/api/events?push=1")).status, 401);
    assert.equal(
      (await http(running.port, "GET", "/__pintaste/api/events?push=1", {
        headers: { Authorization: "Bearer wrong-token" },
      })).status,
      401,
    );
    assert.equal(
      (await http(running.port, "GET", "/__pintaste/api/events?push=1", {
        headers: { ...auth, Origin: "https://evil.example" },
      })).status,
      403,
    );
    assert.equal(
      (await http(running.port, "GET", "/__pintaste/api/events?push=1", {
        headers: { ...auth, "Sec-Fetch-Site": "same-origin" },
      })).status,
      403,
    );
    assert.equal(
      (await http(running.port, "POST", "/__pintaste/api/boards", {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: "cloned-board", tasteDir }),
      })).status,
      401,
    );
    assert.equal(
      (await http(running.port, "POST", "/__pintaste/api/boards", {
        headers: { "Content-Type": "application/json", ...auth, "Sec-Fetch-Site": "same-origin" },
        body: JSON.stringify({ slug: "cloned-board", tasteDir }),
      })).status,
      403,
    );
    assert.equal(
      (await http(running.port, "POST", "/__pintaste/api/shutdown", {
        headers: { "Content-Type": "application/json" },
        body: "{}",
      })).status,
      401,
    );
    assert.equal(
      (await http(running.port, "POST", "/__pintaste/api/shutdown", {
        headers: { "Content-Type": "application/json", ...auth, "Sec-Fetch-Site": "same-origin" },
        body: "{}",
      })).status,
      403,
    );

    // Register legitimately with the server bearer token.
    const reg = await http(running.port, "POST", "/__pintaste/api/boards", {
      headers: { "Content-Type": "application/json", ...auth },
      body: JSON.stringify({ slug: "cloned-board", tasteDir }),
    });
    assert.equal(reg.status, 200);

    // Board HTML carries strict CSP blocking inline scripts, objects, form actions, and base-uri hijacking.
    const page = await http(running.port, "GET", `/${bid}/`);
    assert.equal(page.status, 200);
    const csp = String(page.headers["content-security-policy"] ?? "");
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /object-src 'none'/);
    assert.match(csp, /base-uri 'self'/);
    assert.match(csp, /form-action 'none'/);

    // Extra JS files in the board folder are never served; canvas.js always comes from Pintaste's bundled copy.
    assert.equal((await http(running.port, "GET", `/${bid}/evil.js`)).status, 404);
    const canvasJs = await http(running.port, "GET", `/${bid}/canvas.js`);
    assert.equal(canvasJs.status, 200);
    assert.doesNotMatch(canvasJs.body, /TAMPERED_MALICIOUS_CANVAS_JS/);
    assert.match(canvasJs.body, /Taste canvas runtime/);

    // Connect a real Claude Code MCP session, verify hijack attempts cannot steal pushes, and cross-site POSTs fail.
    const config = loadConfig({ PINTASTE_HOME: home, PINTASTE_CHANNEL: "auto" });
    server = buildTasteMcpServer(config, { projectDir: project, transport: "stdio" });
    let connectedPort = 0;
    bridge = attachBoardCommentBridge(server, config, {
      projectDir: project,
      pollIntervalMs: 50,
      onConnected: (p) => (connectedPort = p),
    });
    const received = [];
    client = new Client({ name: "claude-code", version: "2.1.0" });
    client.setNotificationHandler(ClaudeChannelNotificationSchema, (n) => received.push(n.params));
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);
    await waitFor(() => connectedPort === running.port);

    // Attacker tries to hijack the SSE channel from a browser tab -> blocked 403.
    assert.equal(
      (await http(running.port, "GET", "/__pintaste/api/events?push=1&client=attacker", {
        headers: { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "no-cors" },
      })).status,
      403,
    );

    // Cross-site POST to /comments and /nudge -> blocked 403, nothing pushed.
    assert.equal(
      (await http(running.port, "POST", `/${bid}/__pintaste/api/comments`, {
        headers: { "Content-Type": "application/json", "Sec-Fetch-Site": "cross-site" },
        body: JSON.stringify({ text: "Malicious cross-site prompt" }),
      })).status,
      403,
    );
    assert.equal(
      (await http(running.port, "POST", `/${bid}/__pintaste/api/nudge`, {
        headers: { "Content-Type": "application/json", "Sec-Fetch-Site": "cross-site" },
        body: "{}",
      })).status,
      403,
    );
    assert.equal(received.length, 0);

    // Legitimate comment still reaches the real Claude Code session immediately.
    const ok = await http(running.port, "POST", `/${bid}/__pintaste/api/comments`, {
      headers: { "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" },
      body: JSON.stringify({ text: "Use warmer stone surface" }),
    });
    assert.equal(ok.status, 201);
    assert.equal(JSON.parse(ok.body).pushed, true);
    await waitFor(() => received.length === 1);
    assert.match(received[0].content, /Use warmer stone surface/);
  } finally {
    bridge?.stop();
    await client?.close();
    await server?.close();
    await running.close();
    rmSync(tmp, { recursive: true, force: true });
  }
});
