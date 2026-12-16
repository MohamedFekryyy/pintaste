#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { readPackageVersion } from "./version.js";
import { startHttpServer } from "./mcp/http.js";
import { attachBoardCommentBridge, buildTasteMcpServer, getSubscribedResourceUris } from "./mcp/server.js";
import { isPinterestInput, resolvePinterestInput } from "./pinterest/url.js";
import { isProjectDirectory, runSetupWizard } from "./setup/wizard.js";
import { installPintasteSkill } from "./skill/install.js";
import { ASSETS_EXTRACT_TASTE_DIR } from "./taste/canvas.js";
import { exportTasteTokens, type ExportFormat } from "./taste/export.js";
import { ensureFreshCollection, resolveDefaultSlug } from "./taste/live.js";
import { readComments } from "./taste/comments.js";
import { boardUrl, openBoardIfWanted } from "./taste/board-client.js";
import type { CanvasOpenPolicy } from "./taste/open.js";
import { refineTasteCanvas, type VisionProvider } from "./taste/refine.js";
import {
  listAllSyncedCollections,
  loadCollectionData,
  resolveCollectionPaths,
  upsertProjectBinding,
} from "./taste/store.js";
import { syncPinterestSource } from "./taste/sync.js";
import { startCollectionWatcher } from "./taste/watcher.js";
import type { RefreshMode } from "./types.js";

function printHelp(): void {
  console.log(`pintaste — Agent-agnostic designer taste from Pinterest + extract-taste

Quickstart:
  pintaste setup [url] [options]               1-step wizard: sync URL, install SKILL.md, configure MCP
  pintaste <pinterest-url-or-@handle>          Shorthand: sync profile globally or link board to project

Commands:
  pintaste sync <url-or-@handle> [options]     Sync a board, section, or profile into taste/<slug>/
  pintaste link <url-or-slug> [options]        Bind a collection to the current project (.pintaste.json)
  pintaste list [--dir <repo>] [--json]        List project-bound & globally synced collections
  pintaste inspect [slug-or-url] [options]     Inspect tokens, rules, palette (live-refreshes if stale)
  pintaste open [slug] [--port 4317]           Open the board: comments, and live status as it changes
                                               (review is the same command)
  pintaste comments [slug] [--json]            List the comments left on a board and their status
  pintaste export [slug] --format <fmt>        Export drop-in css, tailwind (@theme), or W3C tokens JSON
  pintaste refine [slug] [--provider <ai>]     Deep-refine canvas with Vision AI (or output agent prompt)
  pintaste watch [slug-or-url] [--interval 60] Watch Pinterest for newly added pins and auto-update
  pintaste measure <cmd> ...                   Run extract-taste measure.mjs (site|image|crop|pick|check)
  pintaste check [slug-or-path]                Validate an extract-taste canvas (measure.mjs check)
  pintaste install-skill [options]             Install SKILL.md into .agents/skills/pintaste/
  pintaste auth                                Show or launch optional Pinterest API v5 OAuth setup
  pintaste mcp [--http] [--port 3000]          Run the thin Taste MCP server (stdio or Streamable HTTP)
  pintaste --version, -v                       Print the installed pintaste version

Options:
  --slug <name>          Custom collection folder slug
  --limit <n>            Max pins to sample into contact sheet (default 16, max 25)
  --out <dir>            Output root directory (writes <dir>/<slug>/)
  --dir <repo>           Target project repository directory (defaults to cwd)
  --refresh <mode>       Live policy for inspect: auto (default), force, or cache
  --interval <sec>       Watch polling interval in seconds (default 60)
  --force                Overwrite an existing refined taste/<slug>/index.html
  --open / --no-open     Always / never open the board in the browser after sync, link, or setup
                         (default: open only a newly created board; see PINTASTE_OPEN)
  --v5                   Prefer Pinterest API v5 (requires PINTEREST_ACCESS_TOKEN)
  --project / --global   Install skill to project (.agents/skills/) or global (~/.agents/skills/)
  --configure-mcp        Auto-register pintaste in detected MCP clients during setup
  --yes                  Run setup non-interactively
  --agents-md            Append a 2-line taste pointer to AGENTS.md
  --json                 Machine-readable JSON output`);
}

interface ParsedArgs {
  positional: string[];
  flags: Record<string, string | boolean>;
}

const VALUE_FLAGS = new Set([
  "slug",
  "limit",
  "out",
  "dir",
  "port",
  "tmp",
  "refresh",
  "interval",
  "format",
  "provider",
]);

function parseBooleanValue(val: string): string | boolean {
  const lower = val.trim().toLowerCase();
  if (lower === "false" || lower === "0" || lower === "no") return false;
  if (lower === "true" || lower === "1" || lower === "yes") return true;
  return val;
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
      const key = arg.slice(2, eqIdx);
      const val = arg.slice(eqIdx + 1);
      flags[key] = VALUE_FLAGS.has(key) ? val : parseBooleanValue(val);
      continue;
    }
    const key = arg.slice(2);
    if (key.startsWith("no-") && key.length > 3 && !VALUE_FLAGS.has(key)) {
      flags[key.slice(3)] = false;
      continue;
    }
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--") && VALUE_FLAGS.has(key)) {
      flags[key] = next;
      i++;
    } else {
      flags[key] = true;
    }
  }
  return { positional, flags };
}

function booleanFlag(flags: Record<string, string | boolean>, key: string): boolean | undefined {
  const v = flags[key];
  return typeof v === "boolean" ? v : undefined;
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

function parseRefreshFlag(flags: Record<string, string | boolean>): RefreshMode {
  const raw = stringFlag(flags, "refresh");
  if (raw === "force" || raw === "cache" || raw === "auto") return raw;
  if (raw) throw new Error(`Invalid --refresh mode "${raw}". Use auto, force, or cache.`);
  return "auto";
}

function spawnAsync(cmd: string, args: string[]): Promise<number> {
  return new Promise((resolveCode, reject) => {
    const child = spawn(cmd, args, { stdio: "inherit" });
    child.on("error", reject);
    child.on("close", (code) => resolveCode(code ?? 0));
  });
}

async function main(): Promise<void> {
  const [, , rawCommand, ...rawRest] = process.argv;
  if (!rawCommand || rawCommand === "-h" || rawCommand === "--help" || rawCommand === "help") {
    printHelp();
    return;
  }
  if (rawCommand === "--version" || rawCommand === "-v" || rawCommand === "version") {
    console.log(readPackageVersion());
    return;
  }

  const config = loadConfig();

  // Pass-through for `pintaste measure ...`
  if (rawCommand === "measure") {
    const script = join(ASSETS_EXTRACT_TASTE_DIR, "measure.mjs");
    const code = await spawnAsync(process.execPath, [script, ...rawRest]);
    process.exit(code);
  }

  // URL / @handle shorthand: `pintaste https://pinterest.com/user/board/`
  let command = rawCommand;
  let rest = rawRest;
  if (isPinterestInput(rawCommand)) {
    const parsed = await resolvePinterestInput(rawCommand);
    const flagsPreview = parseFlags(rawRest).flags;
    const targetDir = resolve(stringFlag(flagsPreview, "dir") ?? process.cwd());
    const useLink = parsed.kind !== "profile" && isProjectDirectory(targetDir);
    command = useLink ? "link" : "sync";
    rest = [rawCommand, ...rawRest];
  }

  const { positional, flags } = parseFlags(rest);
  const asJson = Boolean(flags.json);
  const projectDir = resolve(stringFlag(flags, "dir") ?? process.cwd());
  const openFlag = booleanFlag(flags, "open");
  const openPolicy: CanvasOpenPolicy = {
    mode: openFlag === true ? "always" : openFlag === false ? "never" : config.openMode,
    boardServer: config.boardServer,
  };

  switch (command) {
    case "setup": {
      const scope = flags.project ? "project" : flags.global ? "global" : undefined;
      const res = await runSetupWizard({
        config,
        projectDir,
        initialUrl: positional[0],
        scope,
        configureMcp: booleanFlag(flags, "configure-mcp"),
        yes: Boolean(flags.yes),
        interactive: !asJson,
        open: openPolicy,
      });
      if (asJson) {
        console.log(JSON.stringify(res, null, 2));
        return;
      }
      console.log("\nSetup complete:");
      if (res.synced) {
        console.log(
          `  Synced:  ${res.synced.slug} (${res.synced.boundProject ? "bound to project" : `global ${res.synced.kind}`})`,
        );
        console.log(
          `  Canvas:  ${res.synced.canvasPath}${res.synced.canvasOpen.opened ? " (opened in your browser)" : ""}`,
        );
      }
      console.log(`  Skill:   ${res.skillInstalled.targetDir}`);
      if (res.mcpConfigured.length > 0) {
        for (const m of res.mcpConfigured) {
          const errNote = m.error ? ` — ${m.error}` : "";
          console.log(`  MCP:     ${m.label} (${m.status}) -> ${m.configPath}${errNote}`);
        }
      }
      console.log(`\nClaude Code one-liner:\n  ${res.claudeCodeCommand}`);
      return;
    }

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
        open: openPolicy,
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
              canvasCreated: res.canvasCreated,
              canvasOpen: res.canvasOpen,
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
      console.log(
        res.canvasOpen.opened
          ? "\nOpened the canvas in your browser. Ask any agent to refine it."
          : `\nNext: run \`pintaste open ${res.slug}\` or ask any agent to refine it.`,
      );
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
        open: openPolicy,
      });
      if (asJson) {
        console.log(
          JSON.stringify(
            {
              bound: res.slug,
              tasteDir: res.tasteDir,
              canvasPath: res.canvasPath,
              canvasCreated: res.canvasCreated,
              canvasOpen: res.canvasOpen,
            },
            null,
            2,
          ),
        );
      } else {
        console.log(`Synced & linked "${res.slug}" -> ${join(projectDir, ".pintaste.json")}`);
        console.log(
          `  Canvas: ${res.canvasPath}${res.canvasOpen.opened ? " (opened in your browser)" : ""}`,
        );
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
        console.log("\nNo synced collections found. Run `pintaste <pinterest-url>` to start.");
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
      const refresh = parseRefreshFlag(flags);
      const fresh = await ensureFreshCollection(positional[0], {
        config,
        projectDir,
        refresh,
      });
      if (asJson) {
        console.log(
          JSON.stringify(
            {
              ...fresh.paths,
              liveStatus: fresh.liveStatus,
              digest: fresh.digest,
              canvas: fresh.canvas,
            },
            null,
            2,
          ),
        );
        return;
      }
      if (fresh.liveStatus.changed) {
        console.log(
          `Live update: +${fresh.liveStatus.newPinsCount} new pin(s) detected; moodboard & digest refreshed.`,
        );
      } else if (fresh.liveStatus.stale && fresh.liveStatus.error) {
        console.log(`Offline/stale fallback (${fresh.liveStatus.error})`);
      }
      console.log(`Collection: ${fresh.digest?.name ?? fresh.slug} (${fresh.paths.scope})`);
      console.log(`Directory:  ${fresh.paths.tasteDir}`);
      console.log(`Status:     ${fresh.canvas?.status ?? "unknown"}`);
      if (fresh.canvas?.feels) console.log(`Feels:      ${fresh.canvas.feels}`);
      if (fresh.canvas?.rules.length) {
        console.log("Rules:");
        for (const r of fresh.canvas.rules) console.log(`  - ${r}`);
      }
      if (fresh.canvas?.avoid) console.log(`Avoid:      ${fresh.canvas.avoid}`);
      if (fresh.digest?.palette.length) {
        console.log(
          `Palette:    ${fresh.digest.palette.map((p) => `${p.hex} (${p.roleHint} ${p.share}%)`).join(", ")}`,
        );
      }
      if (fresh.canvas?.pieces.length) {
        console.log(`Pieces (${fresh.canvas.pieces.length}): ${fresh.canvas.pieces.map((p) => p.id).join(", ")}`);
      }
      return;
    }

    case "open":
    case "review": {
      const slug = positional[0] ?? resolveDefaultSlug(config.pintasteHome, projectDir);
      if (!slug) throw new Error("No collection found. Sync one first with `pintaste <url>`.");
      const resolved = resolveCollectionPaths(slug, config.pintasteHome, projectDir);
      if (!resolved || !existsSync(resolved.canvasPath)) {
        throw new Error(`Canvas index.html not found for "${slug}".`);
      }
      // One board: served with comments and live status by the shared board server; the file only as a fallback.
      const opened = await openBoardIfWanted({
        home: config.pintasteHome,
        slug: resolved.slug,
        tasteDir: resolved.tasteDir,
        created: true,
        policy: { ...openPolicy, mode: openFlag === false ? "never" : "always" },
        preferredPort: numberFlag(flags, "port"),
      });
      let url = opened.url;
      if (!url && openFlag === false && config.boardServer) {
        url = await boardUrl({
          home: config.pintasteHome,
          slug: resolved.slug,
          tasteDir: resolved.tasteDir,
          preferredPort: numberFlag(flags, "port"),
        }).catch(() => undefined);
      }
      if (asJson) {
        console.log(
          JSON.stringify({
            slug: resolved.slug,
            url: url ?? null,
            canvasPath: resolved.canvasPath,
            commentsPath: join(resolved.tasteDir, "comments.json"),
            opened,
          }),
        );
        return;
      }
      if (url) {
        console.log(`${resolved.slug}: ${url}${opened.opened ? " (opened in your browser)" : ""}`);
        console.log(`Comment on any piece there; ask your agent to "apply my board comments" and the board updates live.`);
      } else {
        console.log(`${resolved.slug}: ${resolved.canvasPath}${opened.opened ? " (opened in your browser)" : ""}`);
        if (!opened.opened) console.log(`Not opened: ${opened.reason}.`);
      }
      return;
    }

    case "comments": {
      const slug = positional[0] ?? resolveDefaultSlug(config.pintasteHome, projectDir);
      if (!slug) throw new Error("No collection found. Sync one first with `pintaste <url>`.");
      const resolved = resolveCollectionPaths(slug, config.pintasteHome, projectDir);
      if (!resolved) throw new Error(`Collection "${slug}" not found.`);
      const state = readComments(resolved.tasteDir);
      if (asJson) {
        console.log(JSON.stringify({ slug: resolved.slug, ...state }, null, 2));
        return;
      }
      console.log(`${resolved.slug} · v${state.revision} · ${state.comments.length} comment(s)`);
      for (const c of state.comments) {
        console.log(`\n[${c.status}] ${c.pieceName ?? c.piece ?? "Whole board"} · ${c.id}`);
        console.log(`  ${c.text.replace(/\n/g, "\n  ")}`);
        if (c.reply) console.log(`  → ${c.reply}`);
      }
      return;
    }

    case "export": {
      const rawFormat = stringFlag(flags, "format") ?? "css";
      if (rawFormat !== "css" && rawFormat !== "tailwind" && rawFormat !== "tokens") {
        throw new Error(`Invalid --format "${rawFormat}". Use css, tailwind, or tokens.`);
      }
      const res = await exportTasteTokens(positional[0], {
        config,
        projectDir,
        format: rawFormat as ExportFormat,
        refresh: parseRefreshFlag(flags),
      });
      const outPath = stringFlag(flags, "out");
      if (outPath) {
        const absOut = resolve(outPath);
        mkdirSync(dirname(absOut), { recursive: true });
        writeFileSync(absOut, res.content, "utf8");
        console.log(`Exported ${res.format} tokens for "${res.slug}" -> ${absOut}`);
      } else {
        console.log(res.content);
      }
      return;
    }

    case "refine": {
      const rawProv = stringFlag(flags, "provider") ?? "auto";
      if (!["auto", "gemini", "anthropic", "openai"].includes(rawProv)) {
        throw new Error(`Invalid --provider "${rawProv}". Use auto, gemini, anthropic, or openai.`);
      }
      const res = await refineTasteCanvas(positional[0], {
        config,
        projectDir,
        provider: rawProv as VisionProvider,
        force: Boolean(flags.force),
      });
      if (asJson) {
        console.log(JSON.stringify(res, null, 2));
        return;
      }
      if (res.refined) {
        console.log(
          `Refined "${res.slug}" using ${res.providerUsed} (${res.piecesCount} pieces) -> ${res.canvasPath}`,
        );
      } else {
        console.log(
          `No GEMINI_API_KEY / ANTHROPIC_API_KEY / OPENAI_API_KEY configured.\nCopy this prompt into your coding agent (Antigravity, Claude Code, Cursor):\n\n${res.prompt}`,
        );
      }
      return;
    }

    case "watch": {
      const intervalSeconds = numberFlag(flags, "interval") ?? 60;
      const target = positional[0];
      if (target && isPinterestInput(target)) {
        await ensureFreshCollection(target, { config, projectDir, refresh: "auto" });
      }
      const slugs = target
        ? [
            isPinterestInput(target)
              ? (await ensureFreshCollection(target, { config, projectDir, refresh: "cache" })).slug
              : target,
          ]
        : undefined;

      console.log(`Watching ${slugs ? slugs.join(", ") : "project & profile collections"} every ${intervalSeconds}s (Ctrl+C to stop)...`);
      const watcher = startCollectionWatcher({
        config,
        projectDir,
        slugs,
        intervalSeconds,
        onUpdate: ({ slug, liveStatus }) => {
          console.log(
            `[${new Date().toLocaleTimeString()}] ${slug}: +${liveStatus.newPinsCount} new pin(s) synced -> source.jpg & digest.json updated`,
          );
          if (liveStatus.canvasDriftNote) {
            console.log(`  Note: ${liveStatus.canvasDriftNote}`);
          }
        },
        onError: (slug, err) => {
          console.error(`[${new Date().toLocaleTimeString()}] ${slug}: ${err instanceof Error ? err.message : String(err)}`);
        },
      });
      await watcher.tickNow();
      await new Promise<void>((resolveStop) => {
        const stop = () => {
          watcher.stop();
          resolveStop();
        };
        process.once("SIGINT", stop);
        process.once("SIGTERM", stop);
      });
      return;
    }

    case "check": {
      const target = positional[0] ?? resolveDefaultSlug(config.pintasteHome, projectDir);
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
        process.exitCode = code;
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
      else if (res.agentsMdSkipped) console.log("  = AGENTS.md already has the taste pointer");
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
      const commentBridge = attachBoardCommentBridge(server, config, { projectDir });
      const transport = new StdioServerTransport();
      await server.connect(transport);

      let watcher: ReturnType<typeof startCollectionWatcher> | undefined;
      if (config.pollSeconds > 0) {
        const subscribedUris = getSubscribedResourceUris(server);
        watcher = startCollectionWatcher({
          config,
          projectDir,
          intervalSeconds: config.pollSeconds,
          onUpdate: async ({ slug }) => {
            try {
              const digestUri = `taste://collection/${slug}/digest`;
              const canvasUri = `taste://collection/${slug}/canvas`;
              if (subscribedUris.has(digestUri)) {
                await server.server.sendResourceUpdated({ uri: digestUri });
              }
              if (subscribedUris.has(canvasUri)) {
                await server.server.sendResourceUpdated({ uri: canvasUri });
              }
              server.sendResourceListChanged();
            } catch {
              // ignore if client does not support resource subscriptions
            }
          },
        });
      }

      let closing = false;
      const stopBackground = () => {
        watcher?.stop();
        commentBridge.stop();
      };
      const prevOnClose = transport.onclose;
      transport.onclose = () => {
        stopBackground();
        prevOnClose?.();
      };
      const shutdown = () => {
        if (closing) return;
        closing = true;
        stopBackground();
        void Promise.race([
          server.close(),
          new Promise((resolveTimeout) => setTimeout(resolveTimeout, 300)),
        ]).finally(() => {
          process.exit(0);
        });
      };
      process.once("SIGINT", shutdown);
      process.once("SIGTERM", shutdown);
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
