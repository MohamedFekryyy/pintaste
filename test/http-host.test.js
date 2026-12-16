import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { loadConfig } from "../dist/config.js";
import { startHttpServer } from "../dist/mcp/http.js";

async function withServer(env, run) {
  const home = mkdtempSync(join(tmpdir(), "pintaste-http-"));
  const server = startHttpServer(loadConfig({ PINTASTE_HOME: home, PORT: "0", ...env }), { projectDir: home, quiet: true });
  try {
    await once(server, "listening");
    await run(server.address());
  } finally {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    rmSync(home, { recursive: true, force: true });
  }
}

test("The HTTP server listens on this machine only unless PINTASTE_HOST opts in", async () => {
  await withServer({}, (address) => assert.equal(address.address, "127.0.0.1"));
  await withServer({ PINTASTE_HOST: "  " }, (address) => assert.equal(address.address, "127.0.0.1"));
  await withServer({ PINTASTE_HOST: "0.0.0.0" }, (address) => assert.equal(address.address, "0.0.0.0"));
});

async function callTool(port, name, args) {
  const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"${name}","arguments":${args}}}`,
  });
  return { status: res.status, text: await res.text() };
}

const ones = (n) => `[${Array(n).fill("1").join(",")}]`;

test("A list over the limit gets one short error, not one per item", async () => {
  await withServer({}, async ({ port }) => {
    const calls = [
      ["taste_resolve_comments", `{"reply":"x","ids":${ones(200_000)}}`],
      ["taste_resolve_comments", `{"reply":"x","changes":${ones(200_000)}}`],
      ["taste_update_tokens", `{"rules":{"add":${ones(200_000)}}}`],
      ["taste_update_tokens", `{"avoid":{"remove":${ones(200_000)}}}`],
    ];
    for (const [name, args] of calls) {
      const { status, text } = await callTool(port, name, args);
      assert.equal(status, 200);
      assert.match(text, /Input validation error/);
      assert.ok(text.length < 2_000, `${name}: the error was ${text.length} characters`);
    }
  });
});

test("The HTTP server refuses requests over 1 MB and keeps running", async () => {
  await withServer({}, async ({ port }) => {
    assert.equal((await callTool(port, "taste_resolve_comments", `{"reply":"x","ids":${ones(600_000)}}`)).status, 413);
    assert.equal((await fetch(`http://127.0.0.1:${port}/health`)).status, 200);
  });
});
