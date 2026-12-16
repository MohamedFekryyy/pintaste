import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { readPackageVersion } from "../version.js";
import { type ActivityState, readActivity } from "./activity.js";
import { ASSETS_EXTRACT_TASTE_DIR } from "./canvas.js";
import { type TasteComment, addComment, readComments, removeComment, undoLatest } from "./comments.js";
import { readProjectBinding } from "./store.js";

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

const JS_TYPE = "text/javascript; charset=utf-8";
/** Strict CSP for served board pages: blocks inline scripts and untrusted origins while keeping Google Fonts and shadow-DOM styles working. */
export const BOARD_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'self'";

/** Static asset types served from a taste folder. JavaScript is excluded here so cloned boards cannot execute arbitrary scripts on the board server origin. */
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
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

export interface BoardCommentEvent {
  type: "comment" | "nudge";
  boardId: string;
  slug: string;
  tasteDir: string;
  /** Parent project directory when the board sits inside a project's taste/ folder. */
  projectDir?: string;
  comment: TasteComment;
  comments: TasteComment[];
  openCount: number;
  at: string;
}

export interface BoardChannelStatus {
  /** True when a push-capable MCP agent channel (e.g. Claude Code) is subscribed for this board. */
  connected: boolean;
  client?: string;
}

interface EventSubscriber {
  id: string;
  res: ServerResponse;
  projectDir?: string;
  push: boolean;
  client?: string;
  connectedAt: number;
}

function sanitizeClientName(raw: string | null): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 64);
  return cleaned || undefined;
}

function inferProjectDir(tasteDir: string): string | undefined {
  const abs = resolve(tasteDir);
  const parent = dirname(abs);
  if (basename(parent) !== "taste") return undefined;
  const project = dirname(parent);
  if (
    existsSync(join(project, ".pintaste.json")) ||
    existsSync(join(project, ".git")) ||
    existsSync(join(project, "package.json"))
  ) {
    return project;
  }
  return undefined;
}

function subscriberMatchesProject(sub: EventSubscriber, board: BoardEntry): boolean {
  if (!sub.projectDir) return false;
  const boardDir = resolve(board.tasteDir);
  if (boardDir === sub.projectDir || boardDir.startsWith(sub.projectDir + sep)) return true;
  const binding = readProjectBinding(sub.projectDir);
  if (!binding) return false;
  return binding.projectCollections.some(
    (c) =>
      c.slug === board.slug ||
      resolve(sub.projectDir!, c.tasteDir) === boardDir ||
      resolve(c.tasteDir) === boardDir,
  );
}

/**
 * Local SSE hub inside the board server. Connected pintaste-mcp processes subscribe here so new
 * comments reach channel-capable agents (and resource subscribers) immediately without polling disk.
 */
export class BoardEventHub {
  private subscribers = new Map<string, EventSubscriber>();
  private heartbeat: ReturnType<typeof setInterval>;

  constructor(heartbeatMs = 25_000) {
    this.heartbeat = setInterval(() => {
      for (const sub of [...this.subscribers.values()]) {
        if (sub.res.destroyed || sub.res.writableEnded) {
          this.subscribers.delete(sub.id);
          continue;
        }
        try {
          sub.res.write(": ping\n\n");
        } catch {
          this.subscribers.delete(sub.id);
        }
      }
    }, heartbeatMs);
    this.heartbeat.unref();
  }

  subscribe(req: IncomingMessage, res: ServerResponse, params: URLSearchParams): void {
    const rawProject = params.get("projectDir")?.trim();
    const projectDir = rawProject ? resolve(rawProject) : undefined;
    const push = params.get("push") === "1" || params.get("push") === "true";
    const client = sanitizeClientName(params.get("client"));
    const id = randomUUID().slice(0, 12);

    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    });
    res.flushHeaders?.();
    res.write(`event: ready\ndata: ${JSON.stringify({ ok: true, id })}\n\n`);

    const sub: EventSubscriber = { id, res, projectDir, push, client, connectedAt: Date.now() };
    this.subscribers.set(id, sub);

    const cleanup = () => {
      this.subscribers.delete(id);
    };
    req.once("close", cleanup);
    res.once("close", cleanup);
    res.once("error", cleanup);
  }

  private pickTargets(board: BoardEntry): { push: EventSubscriber[]; passive: EventSubscriber[] } {
    const active = [...this.subscribers.values()].filter((s) => !s.res.destroyed && !s.res.writableEnded);
    const projectMatches = active.filter((s) => subscriberMatchesProject(s, board));

    const pushPool = projectMatches.some((s) => s.push)
      ? projectMatches.filter((s) => s.push)
      : active.filter((s) => s.push);
    // Wake one push session (the most recently connected matching session) so parallel windows do not collide.
    pushPool.sort((a, b) => b.connectedAt - a.connectedAt);
    const push = pushPool.length > 0 ? [pushPool[0]] : [];

    const passivePool = projectMatches.some((s) => !s.push)
      ? projectMatches.filter((s) => !s.push)
      : active.filter((s) => !s.push);
    return { push, passive: passivePool };
  }

  channelStatus(board: BoardEntry): BoardChannelStatus {
    const { push } = this.pickTargets(board);
    if (push.length === 0) return { connected: false };
    return { connected: true, ...(push[0].client ? { client: push[0].client } : {}) };
  }

  publishComment(board: BoardEntry, event: BoardCommentEvent): { pushed: boolean; delivered: number } {
    const { push, passive } = this.pickTargets(board);
    const frame = `event: comment\ndata: ${JSON.stringify(event)}\n\n`;
    let pushed = false;
    let delivered = 0;

    for (const sub of [...push, ...passive]) {
      try {
        sub.res.write(frame);
        delivered += 1;
        if (sub.push) pushed = true;
      } catch {
        this.subscribers.delete(sub.id);
      }
    }
    return { pushed, delivered };
  }

  subscriberCount(): number {
    return this.subscribers.size;
  }

  close(): void {
    clearInterval(this.heartbeat);
    for (const sub of this.subscribers.values()) {
      try {
        sub.res.end();
      } catch {
        // ignore close errors
      }
    }
    this.subscribers.clear();
  }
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

function send(
  res: ServerResponse,
  status: number,
  body: string | Buffer,
  type = "text/plain; charset=utf-8",
  extraHeaders: Record<string, string> = {},
): void {
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    ...extraHeaders,
  });
  res.end(body);
}

function hasBrowserFetchHeaders(req: IncomingMessage): boolean {
  return Boolean(req.headers.origin || req.headers["sec-fetch-site"]);
}

function isValidBearer(req: IncomingMessage, expected: string): boolean {
  const auth = req.headers.authorization;
  if (typeof auth !== "string" || !auth.startsWith("Bearer ")) return false;
  const given = auth.slice("Bearer ".length).trim();
  const a = Buffer.from(given, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

function isCrossSiteFetch(req: IncomingMessage): boolean {
  const site = String(req.headers["sec-fetch-site"] ?? "").toLowerCase();
  return Boolean(site && site !== "same-origin" && site !== "none");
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

export function boardState(slug: string, tasteDir: string, channel: BoardChannelStatus = { connected: false }) {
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
    channel,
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
  /** Called on every browser/board request, so an idle server knows it is still wanted. */
  onRequest?: () => void;
  /** Called when a local process asks the server to stop (for example to restart on a new version). */
  onShutdown?: () => void;
  /** Local SSE event hub for pushing comments directly to connected MCP servers. */
  events?: BoardEventHub;
  /** Secret bearer token required on internal control and SSE endpoints (/events, /boards, /shutdown). */
  serverToken?: string;
}

/** Builds the request handler; exported for tests. */
export function createBoardHandler(opts: BoardHandlerOptions) {
  const version = readPackageVersion();
  const channelFor = (board: BoardEntry): BoardChannelStatus =>
    opts.events ? opts.events.channelStatus(board) : { connected: false };
  const guardInternal = (req: IncomingMessage, res: ServerResponse): boolean => {
    if (hasBrowserFetchHeaders(req)) {
      json(res, 403, { error: "Browser requests are not allowed on internal endpoints." });
      return false;
    }
    if (opts.serverToken && !isValidBearer(req, opts.serverToken)) {
      json(res, 401, { error: "Unauthorized." });
      return false;
    }
    return true;
  };

  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    try {
      const port = opts.port();
      // Only answer for our own origin: no DNS rebinding, no cross-site writes.
      const host = (req.headers.host ?? "").toLowerCase();
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(res, 403, "Forbidden host.");
      const url = new URL(req.url ?? "/", `http://${host}`);
      const method = req.method ?? "GET";

      // Background MCP event listeners must not keep an otherwise idle board server alive forever.
      if (url.pathname === `${API}/events` && method === "GET") {
        if (!opts.events) return json(res, 404, { error: "Event stream unavailable." });
        if (!guardInternal(req, res)) return;
        opts.events.subscribe(req, res, url.searchParams);
        return;
      }

      opts.onRequest?.();

      if (isCrossSiteFetch(req)) return json(res, 403, { error: "Cross-site request refused." });

      if (method !== "GET" && method !== "HEAD") {
        const origin = req.headers.origin;
        if (origin && origin !== `http://${host}`) return json(res, 403, { error: "Cross-origin request refused." });
      }

      // Server-wide endpoints.
      if (url.pathname === `${API}/hello` && method === "GET") {
        return json(res, 200, { app: BOARD_SERVER_APP, version, pid: process.pid });
      }
      if (url.pathname === `${API}/boards` && method === "POST") {
        if (!opts.register) return json(res, 404, { error: "This server does not take new boards." });
        if (!guardInternal(req, res)) return;
        if (!String(req.headers["content-type"] ?? "").includes("application/json")) {
          return json(res, 415, { error: "Send JSON." });
        }
        const body = (await readBody(req)) as { slug?: unknown; tasteDir?: unknown };
        const slug = typeof body.slug === "string" ? body.slug : "";
        const tasteDir = typeof body.tasteDir === "string" ? body.tasteDir : "";
        if (!slug || !isBoardFolder(tasteDir)) return json(res, 400, { error: "Not a taste board folder." });
        const entry = opts.register(slug, tasteDir);
        return json(res, 200, { id: entry.id, path: `/${entry.id}/` });
      }
      if (url.pathname === `${API}/shutdown` && method === "POST") {
        if (!opts.onShutdown) return json(res, 404, { error: "Unknown endpoint." });
        if (!guardInternal(req, res)) return;
        json(res, 200, { ok: true });
        setImmediate(() => opts.onShutdown?.());
        return;
      }
      if (method === "POST" && !String(req.headers["content-type"] ?? "").includes("application/json")) {
        return json(res, 415, { error: "Send JSON." });
      }
      if (url.pathname === "/__pintaste/review.js" || url.pathname === "/__pintaste/reading.js") {
        if (method !== "GET" && method !== "HEAD") return send(res, 405, "Method not allowed.");
        const file = url.pathname.endsWith("reading.js") ? "reading.js" : "review.js";
        return send(res, 200, readFileSync(join(ASSETS_REVIEW_DIR, file)), JS_TYPE);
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
        if (route === "/state" && method === "GET") return json(res, 200, boardState(board.slug, root, channelFor(board)));
        if (route === "/comments" && method === "POST") {
          const body = (await readBody(req)) as { text?: unknown; piece?: unknown; pieceName?: unknown };
          const comment = addComment(root, {
            text: String(body.text ?? ""),
            piece: typeof body.piece === "string" ? body.piece : undefined,
            pieceName: typeof body.pieceName === "string" ? body.pieceName : undefined,
          });
          const openComments = readComments(root).comments.filter((c) => c.status === "open");
          const delivery = opts.events
            ? opts.events.publishComment(board, {
                type: "comment",
                boardId: board.id,
                slug: board.slug,
                tasteDir: root,
                projectDir: inferProjectDir(root),
                comment,
                comments: openComments,
                openCount: openComments.length,
                at: new Date().toISOString(),
              })
            : { pushed: false, delivered: 0 };
          return json(res, 201, { comment, pushed: delivery.pushed, state: boardState(board.slug, root, channelFor(board)) });
        }
        if (route === "/nudge" && method === "POST") {
          await readBody(req);
          const openComments = readComments(root).comments.filter((c) => c.status === "open");
          if (openComments.length === 0) {
            return json(res, 200, { sent: false, count: 0, state: boardState(board.slug, root, channelFor(board)) });
          }
          const latest = openComments[openComments.length - 1];
          const delivery = opts.events
            ? opts.events.publishComment(board, {
                type: "nudge",
                boardId: board.id,
                slug: board.slug,
                tasteDir: root,
                projectDir: inferProjectDir(root),
                comment: latest,
                comments: openComments,
                openCount: openComments.length,
                at: new Date().toISOString(),
              })
            : { pushed: false, delivered: 0 };
          return json(res, 200, {
            sent: delivery.pushed,
            count: openComments.length,
            state: boardState(board.slug, root, channelFor(board)),
          });
        }
        const del = route.match(/^\/comments\/(c_[a-z0-9]{1,16})$/);
        if (del && method === "DELETE") {
          if (!removeComment(root, del[1])) return json(res, 409, { error: "Only comments your agent has not picked up can be removed." });
          return json(res, 200, { state: boardState(board.slug, root, channelFor(board)) });
        }
        if (route === "/undo" && method === "POST") {
          const out = undoLatest(root);
          return json(res, 200, { ...out, state: boardState(board.slug, root, channelFor(board)) });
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
        return send(res, 200, readingPage(boardState(board.slug, root).name), TYPES[".html"], {
          "Content-Security-Policy": BOARD_CSP,
        });
      }
      // Always serve canvas.js from Pintaste's own bundled copy so a cloned board cannot execute modified JS on this origin.
      if (rel === "canvas.js") {
        return send(res, 200, readFileSync(join(ASSETS_EXTRACT_TASTE_DIR, "canvas.js")), JS_TYPE);
      }
      const type = TYPES[extname(file).toLowerCase()];
      if (!type || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, "Not found.");
      if (rel === "index.html") {
        return send(res, 200, injectReviewScript(readFileSync(file, "utf8")), type, {
          "Content-Security-Policy": BOARD_CSP,
        });
      }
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
  const events = new BoardEventHub();
  let bound = 0;
  const server = createServer(
    createBoardHandler({ port: () => bound, lookup: (id) => (id === entry.id ? entry : undefined), events }),
  );
  bound = await listenPreferring(server, opts.port ?? DEFAULT_REVIEW_PORT);
  return {
    url: `http://127.0.0.1:${bound}/${entry.id}/`,
    port: bound,
    server,
    close: () => {
      events.close();
      return new Promise((r) => server.close(() => r()));
    },
  };
}
