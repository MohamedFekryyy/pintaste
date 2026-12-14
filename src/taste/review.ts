import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { readPackageVersion } from "../version.js";
import { type ActivityState, readActivity } from "./activity.js";
import { addComment, readComments, removeComment, undoLatest } from "./comments.js";

/**
 * The board server: serves taste boards on 127.0.0.1 with the comment layer added, and tells the page
 * what is happening to each board (first read, update from Pinterest, agent refining, comments being
 * applied). One server serves every board, each under /<slug>-<id>/. What people write is stored in
 * taste/<slug>/comments.json for their agent to pick up.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ASSETS_REVIEW_DIR = resolve(__dirname, "../../assets/review");
export const DEFAULT_REVIEW_PORT = 4317;
/** Identifies a pintaste board server to the processes that look for one. */
export const BOARD_SERVER_APP = "pintaste-board";
const API = "/__pintaste/api";
const MAX_BODY = 16 * 1024;

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
};

export interface BoardEntry {
  id: string;
  slug: string;
  tasteDir: string;
}

/** A board's address on the server: its slug plus a short hash of its folder, so two projects can share a slug. */
export function boardId(slug: string, tasteDir: string): string {
  const safe = slug.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "board";
  return `${safe}-${createHash("sha1").update(resolve(tasteDir)).digest("hex").slice(0, 6)}`;
}

/** A folder the server will serve: an absolute path that already holds a board or a sync in progress. */
export function isBoardFolder(tasteDir: string): boolean {
  if (!tasteDir || resolve(tasteDir) !== tasteDir.replace(/[\\/]+$/, "")) return false;
  return ["index.html", "digest.json", ".activity.json"].some((f) => existsSync(join(tasteDir, f)));
}

/** Adds the comment layer to a canvas page. */
export function injectReviewScript(html: string): string {
  const tag = '<script src="/__pintaste/review.js" defer></script>';
  const at = html.search(/<\/body>/i);
  return at === -1 ? `${html}\n${tag}\n` : `${html.slice(0, at)}${tag}\n${html.slice(at)}`;
}

function send(res: ServerResponse, status: number, body: string | Buffer, type = "text/plain; charset=utf-8"): void {
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  });
  res.end(body);
}

const json = (res: ServerResponse, status: number, payload: unknown) =>
  send(res, status, JSON.stringify(payload), "application/json; charset=utf-8");

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolveBody, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error("Request too large."));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        resolveBody(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {});
      } catch {
        reject(new Error("Body must be JSON."));
      }
    });
    req.on("error", reject);
  });
}

/**
 * What the board is doing, most urgent first:
 * reading (first sync, no board yet) · updating (re-sync) · applying (agent applying comments) ·
 * refining (agent rewriting the starter) · draft (starter, nobody on it) · refined.
 */
export type BoardPhase = "reading" | "waiting" | "updating" | "applying" | "refining" | "draft" | "refined";

const starterCache = new Map<string, { mtimeMs: number; starter: boolean }>();
function isStarterCanvas(canvasPath: string, mtimeMs: number): boolean {
  const hit = starterCache.get(canvasPath);
  if (hit && hit.mtimeMs === mtimeMs) return hit.starter;
  const starter = /Status:\s*starter/i.test(readFileSync(canvasPath, "utf8"));
  starterCache.set(canvasPath, { mtimeMs, starter });
  return starter;
}

export function boardPhase(input: {
  canvasExists: boolean;
  starter: boolean;
  working: boolean;
  activity: ActivityState;
}): BoardPhase {
  const current = input.activity.current;
  if (!input.canvasExists) return current?.kind === "reading" ? "reading" : "waiting";
  if (current?.kind === "updating" || current?.kind === "reading") return "updating";
  if (input.working) return "applying";
  if (current?.kind === "refining" && input.starter) return "refining";
  return input.starter ? "draft" : "refined";
}

export function boardState(slug: string, tasteDir: string) {
  const state = readComments(tasteDir);
  const canvasPath = join(tasteDir, "index.html");
  const canvasExists = existsSync(canvasPath);
  const canvasVersion = canvasExists ? statSync(canvasPath).mtimeMs : 0;
  const starter = canvasExists ? isStarterCanvas(canvasPath, canvasVersion) : true;
  const activity = readActivity(tasteDir);
  let name = slug;
  let pinCount: number | undefined;
  let sampledCount: number | undefined;
  try {
    const digest = JSON.parse(readFileSync(join(tasteDir, "digest.json"), "utf8")) as {
      name?: string;
      pinCount?: number;
      sampledCount?: number;
    };
    if (typeof digest.name === "string" && digest.name.trim()) name = digest.name.trim();
    pinCount = digest.pinCount;
    sampledCount = digest.sampledCount;
  } catch {
    // no digest yet: show the slug and what the sync knows
  }
  const working = Boolean(state.batch);
  return {
    slug,
    name,
    phase: boardPhase({ canvasExists, starter, working, activity }),
    pinCount: pinCount ?? activity.current?.pinCount,
    sampledCount: sampledCount ?? activity.current?.sampledCount,
    activity,
    revision: state.revision,
    canvasVersion,
    working,
    applying: state.comments.filter((c) => c.status === "working").length,
    canUndo: !working && state.history.length > 0,
    comments: state.comments,
    now: new Date().toISOString(),
  };
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** The page shown while the first sync is still reading the board; it turns into the board when it is ready. */
export function readingPage(name: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(name)} · pintaste</title></head>
<body><main id="pt-reading" data-name="${escapeHtml(name)}"></main>
<script src="/__pintaste/reading.js" defer></script></body></html>`;
}

export interface BoardHandlerOptions {
  port: () => number;
  /** Finds a board by id. */
  lookup: (id: string) => BoardEntry | undefined;
  /** Adds a board; when absent the server refuses registrations. */
  register?: (slug: string, tasteDir: string) => BoardEntry;
  /** Called on every request, so an idle server knows it is still wanted. */
  onRequest?: () => void;
  /** Called when a local process asks the server to stop (for example to restart on a new version). */
  onShutdown?: () => void;
}

/** Builds the request handler; exported for tests. */
export function createBoardHandler(opts: BoardHandlerOptions) {
  const version = readPackageVersion();
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    try {
      opts.onRequest?.();
      const port = opts.port();
      // Only answer for our own origin: no DNS rebinding, no cross-site writes.
      const host = (req.headers.host ?? "").toLowerCase();
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(res, 403, "Forbidden host.");
      const url = new URL(req.url ?? "/", `http://${host}`);
      const method = req.method ?? "GET";

      if (method !== "GET" && method !== "HEAD") {
        const origin = req.headers.origin;
        if (origin && origin !== `http://${host}`) return json(res, 403, { error: "Cross-origin request refused." });
        if (method === "POST" && !String(req.headers["content-type"] ?? "").includes("application/json")) {
          return json(res, 415, { error: "Send JSON." });
        }
      }

      // Server-wide endpoints.
      if (url.pathname === `${API}/hello` && method === "GET") {
        return json(res, 200, { app: BOARD_SERVER_APP, version, pid: process.pid });
      }
      if (url.pathname === `${API}/boards` && method === "POST") {
        if (!opts.register) return json(res, 404, { error: "This server does not take new boards." });
        const body = (await readBody(req)) as { slug?: unknown; tasteDir?: unknown };
        const slug = typeof body.slug === "string" ? body.slug : "";
        const tasteDir = typeof body.tasteDir === "string" ? body.tasteDir : "";
        if (!slug || !isBoardFolder(tasteDir)) return json(res, 400, { error: "Not a taste board folder." });
        const entry = opts.register(slug, tasteDir);
        return json(res, 200, { id: entry.id, path: `/${entry.id}/` });
      }
      if (url.pathname === `${API}/shutdown` && method === "POST") {
        if (!opts.onShutdown) return json(res, 404, { error: "Unknown endpoint." });
        json(res, 200, { ok: true });
        setImmediate(() => opts.onShutdown?.());
        return;
      }
      if (url.pathname === "/__pintaste/review.js" || url.pathname === "/__pintaste/reading.js") {
        if (method !== "GET" && method !== "HEAD") return send(res, 405, "Method not allowed.");
        const file = url.pathname.endsWith("reading.js") ? "reading.js" : "review.js";
        return send(res, 200, readFileSync(join(ASSETS_REVIEW_DIR, file)), TYPES[".js"]);
      }
      if (url.pathname === "/" || url.pathname === "/favicon.ico") return send(res, 404, "Open a board from pintaste.");

      // /<id>/... belongs to one board.
      const [, id = "", ...restParts] = url.pathname.split("/");
      const board = opts.lookup(decodeURIComponent(id));
      if (!board) return send(res, 404, "This board is not open here. Run `pintaste open` again.");
      const root = resolve(board.tasteDir);
      if (restParts.length === 0) {
        res.writeHead(308, { Location: `/${board.id}/` });
        return void res.end();
      }
      const rest = `/${restParts.join("/")}`;

      if (rest.startsWith(API)) {
        const route = rest.slice(API.length);
        if (route === "/state" && method === "GET") return json(res, 200, boardState(board.slug, root));
        if (route === "/comments" && method === "POST") {
          const body = (await readBody(req)) as { text?: unknown; piece?: unknown; pieceName?: unknown };
          const comment = addComment(root, {
            text: String(body.text ?? ""),
            piece: typeof body.piece === "string" ? body.piece : undefined,
            pieceName: typeof body.pieceName === "string" ? body.pieceName : undefined,
          });
          return json(res, 201, { comment, state: boardState(board.slug, root) });
        }
        const del = route.match(/^\/comments\/(c_[a-z0-9]{1,16})$/);
        if (del && method === "DELETE") {
          if (!removeComment(root, del[1])) return json(res, 409, { error: "Only comments your agent has not picked up can be removed." });
          return json(res, 200, { state: boardState(board.slug, root) });
        }
        if (route === "/undo" && method === "POST") {
          const out = undoLatest(root);
          return json(res, 200, { ...out, state: boardState(board.slug, root) });
        }
        return json(res, 404, { error: "Unknown endpoint." });
      }

      if (method !== "GET" && method !== "HEAD") return send(res, 405, "Method not allowed.");

      const rel = decodeURIComponent(rest === "/" ? "/index.html" : rest).replace(/^\/+/, "");
      // Never serve dotfiles (.pins, .history, .activity.json) or anything outside the taste folder.
      if (rel.split(/[\\/]/).some((part) => part.startsWith(".") || part === "")) return send(res, 404, "Not found.");
      const file = resolve(root, rel);
      if (!file.startsWith(root + sep)) return send(res, 404, "Not found.");
      if (rel === "index.html" && !existsSync(file)) {
        return send(res, 200, readingPage(boardState(board.slug, root).name), TYPES[".html"]);
      }
      const type = TYPES[extname(file).toLowerCase()];
      if (!type || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, "Not found.");
      if (rel === "index.html") return send(res, 200, injectReviewScript(readFileSync(file, "utf8")), type);
      return send(res, 200, readFileSync(file), type);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!res.headersSent) json(res, 400, { error: message });
    }
  };
}

export function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const onError = (err: NodeJS.ErrnoException) => {
      server.off("listening", onListening);
      reject(err);
    };
    const onListening = () => {
      server.off("error", onError);
      const addr = server.address();
      resolvePort(typeof addr === "object" && addr ? addr.port : port);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, "127.0.0.1");
  });
}

/** Listens on the wanted port, or on a free one when it is taken. */
export async function listenPreferring(server: Server, wanted: number): Promise<number> {
  try {
    return await listen(server, wanted);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EADDRINUSE" || wanted === 0) throw err;
    return listen(server, 0);
  }
}

export interface ReviewServerOptions {
  slug: string;
  tasteDir: string;
  /** Defaults to 4317; when that port is taken a free one is used. 0 always picks a free one. */
  port?: number;
}

export interface ReviewServerHandle {
  url: string;
  port: number;
  server: Server;
  close: () => Promise<void>;
}

/**
 * A board server for one board, in this process. pintaste normally uses the shared background board
 * server (see board-client.ts); this is for tests and for embedding.
 */
export async function startReviewServer(opts: ReviewServerOptions): Promise<ReviewServerHandle> {
  if (!isBoardFolder(resolve(opts.tasteDir))) throw new Error(`No board found in ${opts.tasteDir}.`);
  const entry: BoardEntry = { id: boardId(opts.slug, opts.tasteDir), slug: opts.slug, tasteDir: resolve(opts.tasteDir) };
  let bound = 0;
  const server = createServer(
    createBoardHandler({ port: () => bound, lookup: (id) => (id === entry.id ? entry : undefined) }),
  );
  bound = await listenPreferring(server, opts.port ?? DEFAULT_REVIEW_PORT);
  return {
    url: `http://127.0.0.1:${bound}/${entry.id}/`,
    port: bound,
    server,
    close: () => new Promise((r) => server.close(() => r())),
  };
}
