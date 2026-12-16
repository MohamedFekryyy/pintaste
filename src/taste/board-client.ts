import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readPackageVersion } from "../version.js";
import { DEFAULT_BOARD_IDLE_MS, readBoardServerState } from "./board-server.js";
import { type CanvasOpenPolicy, type CanvasOpenResult, decideCanvasOpen, launchInBrowser } from "./open.js";
import { BOARD_SERVER_APP, DEFAULT_REVIEW_PORT } from "./review.js";

/**
 * Finds the shared board server (or starts it) and opens boards on it. Everything here degrades to the
 * plain board file when the server cannot run, so opening a board never fails because of it.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
const SERVER_ENTRY = resolve(__dirname, "board-server.js");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const readyListeners = new Set<(home: string, port: number) => void>();

/** Runs when ensureBoardServer() starts or finds a board server, so an MCP bridge can connect at once. */
export function onBoardServerReady(fn: (home: string, port: number) => void): () => void {
  readyListeners.add(fn);
  return () => readyListeners.delete(fn);
}

function notifyBoardServerReady(home: string, port: number): void {
  for (const fn of readyListeners) {
    try {
      fn(home, port);
    } catch {
      // ignore listener errors
    }
  }
}

async function call(
  port: number,
  method: string,
  path: string,
  body?: unknown,
  timeoutMs = 1500,
  token?: string,
): Promise<unknown> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: Object.keys(headers).length ? headers : undefined,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? `board server answered ${res.status}`);
  return data;
}

async function hello(port: number): Promise<{ app: string; version: string; pid: number } | null> {
  try {
    const out = (await call(port, "GET", "/__pintaste/api/hello", undefined, 700)) as { app?: string; version?: string; pid?: number };
    return out.app === BOARD_SERVER_APP ? { app: out.app, version: String(out.version), pid: Number(out.pid) } : null;
  } catch {
    return null;
  }
}

export interface EnsureBoardServerOptions {
  home: string;
  /** Port to try first when a server has to be started (default 4317; a free one is used when it is taken). */
  preferredPort?: number;
  idleMs?: number;
  /** How long to wait for a new server to come up. */
  timeoutMs?: number;
}

/** Returns the port of a running board server of this version, starting one when needed. */
export async function ensureBoardServer(opts: EnsureBoardServerOptions): Promise<number> {
  const home = resolve(opts.home);
  const version = readPackageVersion();
  const known = readBoardServerState(home);
  if (known) {
    const live = await hello(known.port);
    if (live && live.version === version && known.token) {
      notifyBoardServerReady(home, known.port);
      return known.port;
    }
    if (live) {
      // An older (or unauthenticated) server is running: ask it to stop so this version takes over.
      await call(known.port, "POST", "/__pintaste/api/shutdown", {}, 1500, known.token).catch(() => undefined);
      for (let i = 0; i < 20 && (await hello(known.port)); i++) await sleep(100);
    }
  }

  mkdirSync(home, { recursive: true });
  const spawnedAt = Date.now();
  const child = spawn(
    process.execPath,
    [
      SERVER_ENTRY,
      "--home",
      home,
      "--port",
      String(opts.preferredPort ?? DEFAULT_REVIEW_PORT),
      "--idle",
      String(opts.idleMs ?? DEFAULT_BOARD_IDLE_MS),
    ],
    { detached: true, stdio: "ignore", windowsHide: true },
  );
  child.on("error", () => undefined);
  child.unref();

  const deadline = spawnedAt + (opts.timeoutMs ?? 5000);
  while (Date.now() < deadline) {
    await sleep(80);
    const state = readBoardServerState(home);
    if (state && state.pid === child.pid && (await hello(state.port))) {
      notifyBoardServerReady(home, state.port);
      return state.port;
    }
  }
  throw new Error("the board server did not start");
}

/** Adds a board to the server and returns its address. */
export async function registerBoard(port: number, slug: string, tasteDir: string, token?: string): Promise<string> {
  const out = (await call(port, "POST", "/__pintaste/api/boards", { slug, tasteDir: resolve(tasteDir) }, 1500, token)) as { path: string };
  return `http://127.0.0.1:${port}${out.path}`;
}

/** The board's address on the shared server, starting the server if needed. */
export async function boardUrl(opts: { home: string; slug: string; tasteDir: string; preferredPort?: number }): Promise<string> {
  const port = await ensureBoardServer({ home: opts.home, preferredPort: opts.preferredPort });
  const token = readBoardServerState(resolve(opts.home))?.token;
  return registerBoard(port, opts.slug, opts.tasteDir, token);
}

export interface OpenBoardOptions {
  home: string;
  slug: string;
  tasteDir: string;
  /** True when this board did not exist before (auto mode only opens new boards). */
  created: boolean;
  policy: CanvasOpenPolicy | undefined;
  preferredPort?: number;
  /** Open taste/<slug>/index.html directly when the server cannot run (default true). */
  fallbackToFile?: boolean;
}

/**
 * Opens a board in the user's browser when the policy allows it: on the shared board server, so it is
 * the one board with comments and live status; or, when the server cannot run, the board file itself.
 */
export async function openBoardIfWanted(opts: OpenBoardOptions): Promise<CanvasOpenResult> {
  if (!opts.policy) return { opened: false, reason: "not requested" };
  const decision = decideCanvasOpen(opts.created, opts.policy);
  if (!decision.opened) return decision;
  try {
    if (opts.policy.boardServer === false) throw new Error("turned off (PINTASTE_BOARD_SERVER=off)");
    const url = await boardUrl(opts);
    return { ...launchInBrowser(url, opts.policy, "opened in the default browser"), url };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    const canvasPath = join(opts.tasteDir, "index.html");
    if (opts.fallbackToFile === false || !existsSync(canvasPath)) {
      return { opened: false, reason: `board server unavailable: ${detail}` };
    }
    const opened = launchInBrowser(canvasPath, opts.policy, `opened the board file (board server unavailable: ${detail})`);
    return opened;
  }
}
