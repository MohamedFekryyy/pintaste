import { existsSync, readFileSync, statSync } from "node:fs";
import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { addComment, readComments, removeComment, undoLatest } from "./comments.js";

/**
 * The review server: serves one taste canvas on 127.0.0.1 with the comment layer added, and stores
 * what people write in taste/<slug>/comments.json for their agent to pick up.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ASSETS_REVIEW_DIR = resolve(__dirname, "../../assets/review");
export const DEFAULT_REVIEW_PORT = 4317;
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

function boardState(slug: string, tasteDir: string) {
  const state = readComments(tasteDir);
  const canvasPath = join(tasteDir, "index.html");
  let name = slug;
  try {
    const digest = JSON.parse(readFileSync(join(tasteDir, "digest.json"), "utf8")) as { name?: string };
    if (typeof digest.name === "string" && digest.name.trim()) name = digest.name.trim();
  } catch {
    // no digest: show the slug
  }
  return {
    slug,
    name,
    revision: state.revision,
    canvasVersion: existsSync(canvasPath) ? statSync(canvasPath).mtimeMs : 0,
    working: Boolean(state.batch),
    canUndo: !state.batch && state.history.length > 0,
    comments: state.comments,
  };
}

/** Builds the request handler; exported for tests. */
export function createReviewHandler(opts: { slug: string; tasteDir: string; port: () => number }) {
  const root = resolve(opts.tasteDir);
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    try {
      const port = opts.port();
      // Only answer for our own origin: no DNS rebinding, no cross-site writes.
      const host = (req.headers.host ?? "").toLowerCase();
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(res, 403, "Forbidden host.");
      const url = new URL(req.url ?? "/", `http://${host}`);
      const method = req.method ?? "GET";

      if (url.pathname.startsWith(API)) {
        if (method !== "GET") {
          const origin = req.headers.origin;
          if (origin && origin !== `http://${host}`) return json(res, 403, { error: "Cross-origin request refused." });
          if (method === "POST" && !String(req.headers["content-type"] ?? "").includes("application/json")) {
            return json(res, 415, { error: "Send JSON." });
          }
        }
        const route = url.pathname.slice(API.length);
        if (route === "/state" && method === "GET") return json(res, 200, boardState(opts.slug, root));
        if (route === "/comments" && method === "POST") {
          const body = (await readBody(req)) as { text?: unknown; piece?: unknown; pieceName?: unknown };
          const comment = addComment(root, {
            text: String(body.text ?? ""),
            piece: typeof body.piece === "string" ? body.piece : undefined,
            pieceName: typeof body.pieceName === "string" ? body.pieceName : undefined,
          });
          return json(res, 201, { comment, state: boardState(opts.slug, root) });
        }
        const del = route.match(/^\/comments\/(c_[a-z0-9]{1,16})$/);
        if (del && method === "DELETE") {
          if (!removeComment(root, del[1])) return json(res, 409, { error: "Only comments your agent has not picked up can be removed." });
          return json(res, 200, { state: boardState(opts.slug, root) });
        }
        if (route === "/undo" && method === "POST") {
          const out = undoLatest(root);
          return json(res, 200, { ...out, state: boardState(opts.slug, root) });
        }
        return json(res, 404, { error: "Unknown endpoint." });
      }

      if (method !== "GET" && method !== "HEAD") return send(res, 405, "Method not allowed.");

      if (url.pathname === "/__pintaste/review.js") {
        return send(res, 200, readFileSync(join(ASSETS_REVIEW_DIR, "review.js")), TYPES[".js"]);
      }

      const rel = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname).replace(/^\/+/, "");
      // Never serve dotfiles (.pins, .history, .check) or anything outside the taste folder.
      if (rel.split(/[\\/]/).some((part) => part.startsWith(".") || part === "")) return send(res, 404, "Not found.");
      const file = resolve(root, rel);
      if (!file.startsWith(root + sep)) return send(res, 404, "Not found.");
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

function listen(server: Server, port: number): Promise<number> {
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

/** Starts the review server for one collection, on 127.0.0.1 only. */
export async function startReviewServer(opts: ReviewServerOptions): Promise<ReviewServerHandle> {
  if (!existsSync(join(opts.tasteDir, "index.html"))) throw new Error(`No canvas found in ${opts.tasteDir}.`);
  let bound = 0;
  const server = createServer(createReviewHandler({ slug: opts.slug, tasteDir: opts.tasteDir, port: () => bound }));
  const wanted = opts.port ?? DEFAULT_REVIEW_PORT;
  try {
    bound = await listen(server, wanted);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EADDRINUSE" || wanted === 0) throw err;
    bound = await listen(server, 0);
  }
  return {
    url: `http://127.0.0.1:${bound}/`,
    port: bound,
    server,
    close: () => new Promise((r) => server.close(() => r())),
  };
}
