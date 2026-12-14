import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CLI = resolve(REPO_ROOT, "dist/cli.js");
const pkg = JSON.parse(readFileSync(resolve(REPO_ROOT, "package.json"), "utf8"));

test("pintaste --version and -v print the package.json version", () => {
  for (const flag of ["--version", "-v"]) {
    const out = execFileSync(process.execPath, [CLI, flag], { encoding: "utf8" });
    assert.equal(out.trim(), pkg.version, `${flag} output`);
  }
});

test("pintaste --help lists --version", () => {
  const out = execFileSync(process.execPath, [CLI, "--help"], { encoding: "utf8" });
  assert.match(out, /--version, -v/);
});

test("every bin target is built executable, so the packed tarball keeps the bit", { skip: process.platform === "win32" }, () => {
  for (const target of Object.values(pkg.bin)) {
    const mode = statSync(resolve(REPO_ROOT, target)).mode;
    assert.equal(mode & 0o111, 0o111, `${target} mode ${(mode & 0o777).toString(8)}`);
  }
});
