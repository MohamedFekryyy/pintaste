import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readPackageVersion } from "../version.js";
import { writeJsonAtomic } from "./store.js";
import {
  BOARD_SERVER_APP,
  type BoardEntry,
  BoardEventHub,
  DEFAULT_REVIEW_PORT,
  boardId,
  createBoardHandler,
  isBoardFolder,
  listenPreferring,
} from "./review.js";

/**
 * The shared board server. One background process serves every board on 127.0.0.1, so a board has one
 * address whether it was opened by a sync, `pintaste open`, or an agent. Whoever needs it first starts
 * it (board-client.ts); it records its port in <pintasteHome>/board-server.json and stops by itself once
 * no board page has talked to it for a while (open boards check in every 1.5 s).
 */

export const BOARD_SERVER_STATE_FILE = "board-server.json";
export const DEFAULT_BOARD_IDLE_MS = 30 * 60_000;

export interface BoardServerState {
  app: string;
  port: number;
  pid: number;
  version: string;
  token?: string;
  startedAt: string;
}

export function boardServerStatePath(home: string): string {
  return join(home, BOARD_SERVER_STATE_FILE);
}

export function readBoardServerState(home: string): BoardServerState | null {
  try {
    const raw = JSON.parse(readFileSync(boardServerStatePath(home), "utf8")) as BoardServerState;
    return raw.app === BOARD_SERVER_APP && typeof raw.port === "number" ? raw : null;
  } catch {
    return null;
  }
}

export interface BoardServerOptions {
  home: string;
  port?: number;
  idleMs?: number;
}

export interface RunningBoardServer {
  port: number;
  token: string;
  close: () => Promise<void>;
  closed: Promise<void>;
}

/** Boards synced on this machine, from the global registry, so a board survives a server restart. */
function boardsFromRegistry(home: string): Array<{ slug: string; tasteDir: string }> {
  try {
    const raw = JSON.parse(readFileSync(join(home, "registry.json"), "utf8")) as {
      collections?: Record<string, { slug?: string; tasteDir?: string }>;
    };
    return Object.values(raw.collections ?? {})
      .filter((c): c is { slug: string; tasteDir: string } => typeof c.slug === "string" && typeof c.tasteDir === "string");
  } catch {
    return [];
  }
}

export async function runBoardServer(opts: BoardServerOptions): Promise<RunningBoardServer> {
  const home = resolve(opts.home);
  const idleMs = opts.idleMs ?? DEFAULT_BOARD_IDLE_MS;
  const boards = new Map<string, BoardEntry>();
  const register = (slug: string, tasteDir: string): BoardEntry => {
    const entry: BoardEntry = { id: boardId(slug, tasteDir), slug, tasteDir: resolve(tasteDir) };
    boards.set(entry.id, entry);
    return entry;
  };
  const lookup = (id: string): BoardEntry | undefined => {
    const known = boards.get(id);
    if (known) return known;
    for (const c of boardsFromRegistry(home)) {
      if (boardId(c.slug, c.tasteDir) === id && isBoardFolder(resolve(c.tasteDir))) return register(c.slug, c.tasteDir);
    }
    return undefined;
  };

  let lastSeen = Date.now();
  let bound = 0;
  let closing: Promise<void> | null = null;
  let resolveClosed: () => void = () => undefined;
  const closed = new Promise<void>((r) => (resolveClosed = r));
  const events = new BoardEventHub();
  const token = randomBytes(32).toString("hex");

  const server = createServer(
    createBoardHandler({
      port: () => bound,
      lookup,
      register,
      onRequest: () => (lastSeen = Date.now()),
      onShutdown: () => void close(),
      events,
      serverToken: token,
    }),
  );
  bound = await listenPreferring(server, opts.port ?? DEFAULT_REVIEW_PORT);

  const state: BoardServerState = {
    app: BOARD_SERVER_APP,
    port: bound,
    pid: process.pid,
    version: readPackageVersion(),
    token,
    startedAt: new Date().toISOString(),
  };
  writeJsonAtomic(boardServerStatePath(home), state, 0o600);

  const idleTimer = setInterval(() => {
    if (Date.now() - lastSeen > idleMs) void close();
  }, Math.max(250, Math.min(60_000, Math.floor(idleMs / 4))));

  function close(): Promise<void> {
    if (closing) return closing;
    clearInterval(idleTimer);
    events.close();
    closing = new Promise<void>((r) => {
      server.close(() => r());
      server.closeAllConnections();
    }).then(() => {
      const current = readBoardServerState(home);
      if (current && current.pid === state.pid && current.port === state.port) {
        rmSync(boardServerStatePath(home), { force: true });
      }
      resolveClosed();
    });
    return closing;
  }

  return { port: bound, token, close, closed };
}

function argValue(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

/** `node dist/taste/board-server.js --home <dir> [--port 4317] [--idle <ms>]`, started detached by board-client.ts. */
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const home = argValue(args, "--home");
  if (!home || !existsSync(home)) {
    console.error("board-server: --home <pintaste home> is required");
    process.exit(2);
  }
  const port = Number(argValue(args, "--port") ?? DEFAULT_REVIEW_PORT);
  const idle = Number(argValue(args, "--idle") ?? DEFAULT_BOARD_IDLE_MS);
  const running = await runBoardServer({
    home,
    port: Number.isInteger(port) && port >= 0 ? port : DEFAULT_REVIEW_PORT,
    idleMs: Number.isFinite(idle) && idle > 0 ? idle : DEFAULT_BOARD_IDLE_MS,
  });
  const stop = () => void running.close();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  await running.closed;
  process.exit(0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
