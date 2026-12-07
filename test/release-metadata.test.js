import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { MCP_SERVER_VERSION } from "../dist/mcp/server.js";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (name) => JSON.parse(readFileSync(resolve(REPO_ROOT, name), "utf8"));

test("server.json, package.json, and the MCP server agree on name and version", () => {
  const pkg = readJson("package.json");
  const server = readJson("server.json");

  assert.equal(server.name, pkg.mcpName);
  assert.equal(server.version, pkg.version);
  assert.equal(MCP_SERVER_VERSION, pkg.version);

  assert.equal(server.packages.length, 1);
  const [npmPackage] = server.packages;
  assert.equal(npmPackage.registryType, "npm");
  assert.equal(npmPackage.identifier, pkg.name);
  assert.equal(npmPackage.version, pkg.version);
  assert.equal(npmPackage.transport.type, "stdio");
  assert.deepEqual(
    npmPackage.packageArguments.map((arg) => arg.value),
    ["mcp"],
  );

  // The MCP Registry rejects descriptions longer than 100 characters.
  assert.ok(server.description.length <= 100, `description is ${server.description.length} chars`);
});
