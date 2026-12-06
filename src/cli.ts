#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { startHttpServer } from "./mcp/http.js";
import { buildTasteMcpServer } from "./mcp/server.js";
import { installPintasteSkill } from "./skill/install.js";
import { ASSETS_EXTRACT_TASTE_DIR } from "./taste/canvas.js";
import {
  listAllSyncedCollections,
  loadCollectionData,
  resolveCollectionPaths,
  upsertProjectBinding,
} from "./taste/store.js";
import { syncPinterestSource } from "./taste/sync.js";

function printHelp(): void {
  console.log(`pintaste — Agent-agnostic designer taste from Pinterest + extract-taste

Usage:
  pintaste sync <url-or-@handle> [options]     Sync a board, section, or profile into taste/<slug>/
  pintaste link <url-or-slug> [options]        Bind a collection to the current project (.pintaste.json)
  pintaste list [--dir <repo>] [--json]        List project-bound & globally synced collections
  pintaste inspect <slug> [--dir <repo>]       Inspect a collection's tokens, rules, and palette
  pintaste open <slug> [--dir <repo>]          Open taste/<slug>/index.html in the default browser
  pintaste measure <cmd> ...                   Run extract-taste measure.mjs (site|image|crop|pick|check)
  pintaste check <slug-or-path>                Validate an extract-taste canvas (measure.mjs check)
  pintaste install-skill [options]             Install SKILL.md into .agents/skills/pintaste/
  pintaste auth                                Show or launch optional Pinterest API v5 OAuth setup
  pintaste mcp [--http] [--port 3000]          Run the thin Taste MCP server (stdio or Streamable HTTP)

Options:
  --slug <name>      Custom collection folder slug
  --limit <n>        Max pins to sample into contact sheet (default 16, max 25)
  --out <dir>        Output root directory (writes <dir>/<slug>/)
  --dir <repo>       Target project repository directory (defaults to cwd)
  --force            Overwrite an existing taste/<slug>/index.html
  --v5               Prefer Pinterest API v5 (requires PINTEREST_ACCESS_TOKEN)
  --project          Install skill to <repo>/.agents/skills/pintaste/ (default)
  --global           Install skill to ~/.agents/skills/pintaste/
  --agents-md        Append a 2-line taste pointer to AGENTS.md
  --json             Machine-readable JSON output`);
}

interface ParsedArgs {
  positional: string[];
  flags: Record<string, string | boolean>;
}

function parseFlags(argv: string[]): ParsedArgs {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const eqIdx = arg.indexOf("=");
    if (eqIdx !== -1) {
      flags[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
      continue;
    }
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--") && ["slug", "limit", "out", "dir", "port", "tmp"].includes(key)) {
      flags[key] = next;
      i++;
    } else {
      flags[key] = true;
    }
  }
  return { positional, flags };
}

function stringFlag(flags: Record<string, string | boolean>, key: string): string | undefined {
  const v = flags[key];
  return typeof v === "string" ? v : undefined;
}

function numberFlag(flags: Record<string, string | boolean>, key: string): number | undefined {
  const v = stringFlag(flags, key);
  if (!v) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function spawnAsync(cmd: string, args: string[]): Promise<number> {
  return new Promise((resolveCode, reject) => {
    const child = spawn(cmd, args, { stdio: "inherit" });
    child.on("error", reject);
    child.on("close", (code) => resolveCode(code ?? 0));
  });
}

async function main(): Promise<void> {
  const [, , command, ...rest] = process.argv;
  if (!command || command === "-h" || command === "--help" || command === "help") {
    printHelp();
    return;
  }

  const config = loadConfig();

  // Pass-through for `pintaste measure ...` before flag parsing mangles measure.mjs args
  if (command === "measure") {
    const script = join(ASSETS_EXTRACT_TASTE_DIR, "measure.mjs");
    const code = await spawnAsync(process.execPath, [script, ...rest]);
    process.exit(code);
  }

  const { positional, flags } = parseFlags(rest);
  const asJson = Boolean(flags.json);
  const projectDir = resolve(stringFlag(flags, "dir") ?? process.cwd());

  switch (command) {
    case "sync": {
      const target = positional[0];
      if (!target) {
        throw new Error("Usage: pintaste sync <pinterest-url-or-@handle> [--slug name] [--limit 16]");
      }
      const res = await syncPinterestSource(target, {
        config,
        slug: stringFlag(flags, "slug"),
        limit: numberFlag(flags, "limit"),
        outDir: stringFlag(flags, "out"),
        projectDir,
        bindProject: Boolean(flags.link),
        force: Boolean(flags.force),
        useV5: Boolean(flags.v5),
      });

      if (asJson) {
        console.log(
          JSON.stringify(
            {
              slug: res.slug,
              tasteDir: res.tasteDir,
              canvasPath: res.canvasPath,
              sheetPath: res.sheetPath,
              digestPath: res.digestPath,
              createdStarter: res.createdStarter,
              polarity: res.digest.polarity,
              warmth: res.digest.warmth,
              sampledCount: res.digest.sampledCount,
              palette: res.digest.palette,
            },
            null,
            2,
          ),
        );
        return;
      }

      console.log(`Synced "${res.digest.name}" (${res.digest.sampledCount} pins)`);
      console.log(`  Canvas:    ${res.canvasPath}`);
      console.log(`  Moodboard: ${res.sheetPath}`);
      console.log(`  Polarity:  ${res.digest.polarity} (${res.digest.warmth})`);
      console.log(
        `  Palette:   ${res.digest.palette.map((p) => `${p.hex} (${p.roleHint} ${p.share}%)`).join(" · ")}`,
      );
      if (res.digest.childBoards?.length) {
        console.log(`  Boards:    ${res.digest.childBoards.slice(0, 6).map((b) => b.slug).join(", ")}`);
      }
      console.log(`\nNext: open ${res.canvasPath} or ask any agent to refine it with the pintaste skill.`);
      return;
    }

    case "link": {
      const target = positional[0];
      if (!target) {
        throw new Error("Usage: pintaste link <pinterest-url-or-slug> [--dir <repo>]");
      }
      const existing = resolveCollectionPaths(target, config.pintasteHome, projectDir);
      if (existing) {
        const { digest } = loadCollectionData(existing);
        const binding = upsertProjectBinding(projectDir, {
          slug: existing.slug,
          sourceUrl: digest?.sourceUrl ?? existing.slug,
          kind: digest?.kind ?? "board",
          tasteDir: existing.tasteDir,
          syncedAt: digest?.fetchedAt ?? new Date().toISOString(),
        });
        if (asJson) {
          console.log(JSON.stringify({ bound: existing.slug, binding }, null, 2));
        } else {
          console.log(`Linked "${existing.slug}" -> ${join(projectDir, ".pintaste.json")}`);
        }
        return;
      }

      const res = await syncPinterestSource(target, {
        config,
        slug: stringFlag(flags, "slug"),
        limit: numberFlag(flags, "limit"),
        projectDir,
        bindProject: true,
        force: Boolean(flags.force),
        useV5: Boolean(flags.v5),
      });
      if (asJson) {
        console.log(JSON.stringify({ bound: res.slug, tasteDir: res.tasteDir, canvasPath: res.canvasPath }, null, 2));
      } else {
        console.log(`Synced & linked "${res.slug}" -> ${join(projectDir, ".pintaste.json")}`);
        console.log(`  Canvas: ${res.canvasPath}`);
      }
      return;
    }

    case "list": {
      const listing = listAllSyncedCollections(config.pintasteHome, projectDir);
      if (asJson) {
        console.log(JSON.stringify(listing, null, 2));
        return;
      }
      console.log(`Project: ${listing.projectDir}`);
      console.log(`Profile: ${listing.profileSlug ?? "(none synced yet)"}`);
      if (listing.collections.length === 0) {
        console.log("\nNo synced collections found. Run `pintaste sync <pinterest-url>` to start.");
        return;
      }
      console.log("\nCollections:");
      for (const c of listing.collections) {
        console.log(
          `  - ${c.slug} [${c.scope}, ${c.status}, ${c.polarity ?? "?"}] — ${c.name} (${c.tasteDir})`,
        );
      }
      return;
    }

    case "inspect": {
      const slug = positional[0];
      if (!slug) {
        throw new Error("Usage: pintaste inspect <slug> [--dir <repo>] [--json]");
      }
      const resolved = resolveCollectionPaths(slug, config.pintasteHome, projectDir);
      if (!resolved) {
        throw new Error(`Collection "${slug}" not found. Run \`pintaste list\` to see available slugs.`);
      }
      const data = loadCollectionData(resolved);
      if (asJson) {
        console.log(JSON.stringify({ ...resolved, ...data }, null, 2));
        return;
      }
      console.log(`Collection: ${data.digest?.name ?? resolved.slug} (${resolved.scope})`);
      console.log(`Directory:  ${resolved.tasteDir}`);
      console.log(`Status:     ${data.canvas?.status ?? "unknown"}`);
      if (data.canvas?.feels) console.log(`Feels:      ${data.canvas.feels}`);
      if (data.canvas?.rules.length) {
        console.log("Rules:");
        for (const r of data.canvas.rules) console.log(`  - ${r}`);
      }
      if (data.canvas?.avoid) console.log(`Avoid:      ${data.canvas.avoid}`);
      if (data.digest?.palette.length) {
        console.log(
          `Palette:    ${data.digest.palette.map((p) => `${p.hex} (${p.roleHint} ${p.share}%)`).join(", ")}`,
        );
      }
      if (data.canvas?.pieces.length) {
        console.log(`Pieces (${data.canvas.pieces.length}): ${data.canvas.pieces.map((p) => p.id).join(", ")}`);
      }
      return;
    }

    case "open": {
      const slug = positional[0];
      if (!slug) throw new Error("Usage: pintaste open <slug> [--dir <repo>]");
      const resolved = resolveCollectionPaths(slug, config.pintasteHome, projectDir);
      if (!resolved || !existsSync(resolved.canvasPath)) {
        throw new Error(`Canvas index.html not found for "${slug}".`);
      }
      const opener =
        process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open";
      const code = await spawnAsync(opener, [resolved.canvasPath]);
      process.exit(code);
      return;
    }

    case "check": {
      const target = positional[0];
      if (!target) throw new Error("Usage: pintaste check <slug-or-index.html> [--tmp <dir>]");
      const resolved = resolveCollectionPaths(target, config.pintasteHome, projectDir);
      const htmlPath = resolved?.canvasPath ?? resolve(target);
      if (!existsSync(htmlPath)) {
        throw new Error(`Canvas file not found: ${htmlPath}`);
      }
      const script = join(ASSETS_EXTRACT_TASTE_DIR, "measure.mjs");
      const tmp = stringFlag(flags, "tmp") ?? mkdtempSync(join(tmpdir(), "pintaste-check-"));
      try {
        const code = await spawnAsync(process.execPath, [script, "check", htmlPath, tmp]);
        process.exit(code);
      } finally {
        if (!flags.tmp) rmSync(tmp, { recursive: true, force: true });
      }
      return;
    }

    case "install-skill": {
      const scope = flags.global ? "global" : "project";
      const res = installPintasteSkill({
        scope,
        projectDir,
        updateAgentsMd: Boolean(flags["agents-md"]),
      });
      if (asJson) {
        console.log(JSON.stringify(res, null, 2));
        return;
      }
      console.log(`Installed pintaste skill (${scope}) -> ${res.targetDir}`);
      for (const f of res.filesInstalled) console.log(`  + ${f}`);
      if (res.agentsMdUpdated) console.log(`  + Updated ${res.agentsMdUpdated}`);
      return;
    }

    case "auth": {
      if (config.appId && config.appSecret) {
        const port = numberFlag(flags, "port") ?? config.port;
        console.log(`Launching local OAuth helper on http://localhost:${port}/auth ...`);
        startHttpServer({ ...config, port });
        return;
      }
      console.log(`Pinterest API v5 OAuth is optional (public boards/profiles work without any token).

To unlock secret/private boards:
  1. Create an app at https://developers.pinterest.com/apps/
  2. Either generate a token in the dashboard and set:
       export PINTEREST_ACCESS_TOKEN="your_token"
  3. Or set PINTEREST_APP_ID and PINTEREST_APP_SECRET, register
     http://localhost:3000/auth/callback as redirect URI, and re-run \`pintaste auth\`.`);
      return;
    }

    case "mcp": {
      if (flags.http) {
        const port = numberFlag(flags, "port") ?? config.port;
        startHttpServer({ ...config, port });
        return;
      }
      const server = buildTasteMcpServer(config, { projectDir });
      const transport = new StdioServerTransport();
      await server.connect(transport);
      return;
    }

    default:
      throw new Error(`Unknown command "${command}". Run \`pintaste --help\` for usage.`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
