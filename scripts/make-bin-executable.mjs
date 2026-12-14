// Marks every `bin` target in package.json as executable after `tsc` writes it.
// tsc emits 0644 files, and npm packs file modes as they are, so without this the
// published `pintaste` / `pintaste-mcp` commands fail with "permission denied".
// chmod is a no-op on Windows, where npm creates .cmd shims instead.
import { chmodSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
const targets = typeof pkg.bin === "string" ? [pkg.bin] : Object.values(pkg.bin ?? {});

for (const target of new Set(targets)) {
  const file = resolve(root, target);
  chmodSync(file, statSync(file).mode | 0o111);
}
