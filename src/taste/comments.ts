import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { VisualDigest } from "../types.js";
import { withFileLock, writeJsonAtomic } from "./store.js";

/**
 * Comment mode: people leave comments on pieces of a taste canvas, and their agent applies them to the
 * board (index.html) and the taste JSON (digest.json) together. Everything lives in
 * taste/<slug>/comments.json; snapshots for undo live in taste/<slug>/.history/.
 */

export const COMMENTS_FILE = "comments.json";
export const HISTORY_DIR = ".history";
const MAX_COMMENT_CHARS = 2000;
const MAX_REPLY_CHARS = 2000;
const MAX_HISTORY = 20;
/** The names snapshotFiles() makes. comments.json is committed, so a cloned repo can put anything there. */
const SNAPSHOT_NAME_RE = /^r\d+-[a-z0-9]+$/;
const TOKEN_NAME_RE = /^--taste-[a-z0-9-]{1,60}$/;
const TOKEN_VALUE_RE = /^[^;{}<>\r\n]{1,200}$/;
const PIECE_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

export type CommentStatus = "open" | "working" | "applied" | "declined" | "reverted";

export interface TasteChange {
  /** token: a --taste-* custom property; rule/avoid: a line in designSystem; piece: an edit to a canvas piece; note: anything else. */
  kind: "token" | "rule" | "avoid" | "piece" | "note";
  /** Token name or piece name. */
  name?: string;
  before?: string;
  after?: string;
  /** Rule or avoid line, or a short description of a piece edit. */
  text?: string;
}

export interface TasteComment {
  id: string;
  /** Template id of the canvas piece the comment is on; absent for the whole board. */
  piece?: string;
  pieceName?: string;
  text: string;
  status: CommentStatus;
  createdAt: string;
  claimedAt?: string;
  resolvedAt?: string;
  /** Board revision the change was saved as (applied comments only). */
  revision?: number;
  /** The agent's short answer: what it changed, or why it did not. */
  reply?: string;
  changes?: TasteChange[];
  batch?: string;
}

/** Edits made through comments, re-applied to digest.json whenever a sync rebuilds it. */
export interface CommentOverrides {
  tokens: Record<string, string>;
  rulesAdded: string[];
  rulesRemoved: string[];
  avoidAdded: string[];
  avoidRemoved: string[];
}

export interface CommentBatch {
  id: string;
  /** Snapshot taken before the agent started, restored by undo. */
  snapshot: string;
  startedAt: string;
  changes: TasteChange[];
}

export interface CommentHistoryEntry {
  revision: number;
  snapshot: string;
  ids: string[];
  at: string;
}

export interface CommentsState {
  version: 1;
  /** Board version shown to people: 1 for the board as synced, +1 for every applied batch or undo. */
  revision: number;
  comments: TasteComment[];
  overrides: CommentOverrides;
  batch: CommentBatch | null;
  history: CommentHistoryEntry[];
}

function emptyOverrides(): CommentOverrides {
  return { tokens: {}, rulesAdded: [], rulesRemoved: [], avoidAdded: [], avoidRemoved: [] };
}

function emptyState(): CommentsState {
  return { version: 1, revision: 1, comments: [], overrides: emptyOverrides(), batch: null, history: [] };
}

function commentsPath(tasteDir: string): string {
  return join(tasteDir, COMMENTS_FILE);
}

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === "string");

function isSnapshotName(name: unknown): name is string {
  return typeof name === "string" && SNAPSHOT_NAME_RE.test(name);
}

function isRealDir(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
}

/** Undo and cleanup delete folders in here, so .history must be a folder of this board, not a link elsewhere. */
function historyDir(tasteDir: string): string {
  const dir = join(tasteDir, HISTORY_DIR);
  if (lstatSync(dir, { throwIfNoEntry: false }) && !isRealDir(dir)) {
    throw new Error(`${dir} is not a regular folder. Remove it, then try again.`);
  }
  return dir;
}

/** Reads comments.json, tolerating a missing or damaged file. */
export function readComments(tasteDir: string): CommentsState {
  const path = commentsPath(tasteDir);
  if (!existsSync(path)) return emptyState();
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as Partial<CommentsState>;
    const state = emptyState();
    if (typeof raw.revision === "number" && raw.revision >= 1) state.revision = Math.floor(raw.revision);
    if (Array.isArray(raw.comments)) {
      state.comments = raw.comments.filter(
        (c): c is TasteComment => !!c && typeof c.id === "string" && typeof c.text === "string" && typeof c.status === "string",
      );
    }
    const o = raw.overrides as Partial<CommentOverrides> | undefined;
    if (o && typeof o === "object") {
      if (o.tokens && typeof o.tokens === "object" && !Array.isArray(o.tokens)) {
        for (const [k, v] of Object.entries(o.tokens)) {
          if (TOKEN_NAME_RE.test(k) && typeof v === "string" && TOKEN_VALUE_RE.test(v)) state.overrides.tokens[k] = v;
        }
      }
      if (isStringArray(o.rulesAdded)) state.overrides.rulesAdded = o.rulesAdded;
      if (isStringArray(o.rulesRemoved)) state.overrides.rulesRemoved = o.rulesRemoved;
      if (isStringArray(o.avoidAdded)) state.overrides.avoidAdded = o.avoidAdded;
      if (isStringArray(o.avoidRemoved)) state.overrides.avoidRemoved = o.avoidRemoved;
    }
    if (raw.batch && typeof raw.batch.id === "string" && isSnapshotName(raw.batch.snapshot)) {
      state.batch = { ...raw.batch, changes: Array.isArray(raw.batch.changes) ? raw.batch.changes : [] };
    }
    if (Array.isArray(raw.history)) state.history = raw.history.filter((h) => h && isSnapshotName(h.snapshot));
    return state;
  } catch {
    return emptyState();
  }
}

/** Keeps an unreadable comments.json aside instead of overwriting it with an empty state. */
function preserveUnreadable(tasteDir: string): void {
  const path = commentsPath(tasteDir);
  if (!existsSync(path)) return;
  try {
    JSON.parse(readFileSync(path, "utf8"));
  } catch {
    copyFileSync(path, join(tasteDir, `comments.unreadable-${Date.now()}.json`));
  }
}

function mutate<T>(tasteDir: string, fn: (state: CommentsState) => T): T {
  const path = commentsPath(tasteDir);
  return withFileLock(path, () => {
    preserveUnreadable(tasteDir);
    const state = readComments(tasteDir);
    const out = fn(state);
    writeJsonAtomic(path, state);
    return out;
  });
}

export function hasAppliedComments(tasteDir: string): boolean {
  if (!existsSync(commentsPath(tasteDir))) return false;
  return readComments(tasteDir).comments.some((c) => c.status === "applied");
}

export function countComments(tasteDir: string): { open: number; working: number; applied: number; revision: number } {
  const state = readComments(tasteDir);
  const count = (s: CommentStatus) => state.comments.filter((c) => c.status === s).length;
  return { open: count("open"), working: count("working"), applied: count("applied"), revision: state.revision };
}

export interface NewComment {
  text: string;
  piece?: string;
  pieceName?: string;
}

export function addComment(tasteDir: string, input: NewComment): TasteComment {
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!text) throw new Error("A comment needs some text.");
  if (text.length > MAX_COMMENT_CHARS) throw new Error(`Comments are limited to ${MAX_COMMENT_CHARS} characters.`);
  const piece = input.piece && PIECE_ID_RE.test(input.piece) ? input.piece : undefined;
  const pieceName = piece && typeof input.pieceName === "string" ? input.pieceName.trim().slice(0, 80) || undefined : undefined;
  const comment: TasteComment = {
    id: `c_${randomUUID().slice(0, 8)}`,
    ...(piece ? { piece } : {}),
    ...(pieceName ? { pieceName } : {}),
    text,
    status: "open",
    createdAt: new Date().toISOString(),
  };
  mutate(tasteDir, (state) => state.comments.push(comment));
  return comment;
}

/** Withdraws a comment the agent has not picked up yet. */
export function removeComment(tasteDir: string, id: string): boolean {
  return mutate(tasteDir, (state) => {
    const i = state.comments.findIndex((c) => c.id === id && c.status === "open");
    if (i === -1) return false;
    state.comments.splice(i, 1);
    return true;
  });
}

/** Collections synced before comment mode have a .gitignore without .history/: add it before the first snapshot. */
function ensureHistoryIgnored(tasteDir: string): void {
  const ignore = join(tasteDir, ".gitignore");
  const current = existsSync(ignore) ? readFileSync(ignore, "utf8") : "";
  if (current.split(/\r?\n/).some((l) => l.trim() === ".history/" || l.trim() === ".history")) return;
  writeFileSync(ignore, `${current}${current && !current.endsWith("\n") ? "\n" : ""}.history/\n`, "utf8");
}

function snapshotFiles(tasteDir: string, state: CommentsState): string {
  ensureHistoryIgnored(tasteDir);
  const id = `r${state.revision}-${Date.now().toString(36)}`;
  const dir = join(historyDir(tasteDir), id);
  mkdirSync(dir, { recursive: true });
  for (const f of ["index.html", "digest.json"]) {
    const src = join(tasteDir, f);
    if (existsSync(src)) copyFileSync(src, join(dir, f));
  }
  writeFileSync(join(dir, "overrides.json"), JSON.stringify(state.overrides, null, 2), "utf8");
  return id;
}

/**
 * Hands the open comments to the agent: they become `working`, and the board and digest are
 * snapshotted once per batch so the whole batch can be undone.
 */
export function claimComments(tasteDir: string): { comments: TasteComment[]; batch: CommentBatch | null } {
  return mutate(tasteDir, (state) => {
    const open = state.comments.filter((c) => c.status === "open");
    if (open.length > 0 && !state.batch) {
      state.batch = { id: `b_${randomUUID().slice(0, 8)}`, snapshot: snapshotFiles(tasteDir, state), startedAt: new Date().toISOString(), changes: [] };
    }
    const now = new Date().toISOString();
    for (const c of open) {
      c.status = "working";
      c.claimedAt = now;
      c.batch = state.batch?.id;
    }
    return { comments: state.comments.filter((c) => c.status === "working"), batch: state.batch };
  });
}

// ---------- editing the board and the digest together ----------

interface CssBlock {
  /** Absolute offsets of the block body in the HTML (between the braces). */
  start: number;
  end: number;
}

function rootBlocks(html: string): CssBlock[] {
  const blocks: CssBlock[] = [];
  const styleRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  for (const m of html.matchAll(styleRe)) {
    const cssStart = (m.index ?? 0) + m[0].indexOf(">") + 1;
    const css = m[1];
    for (const r of css.matchAll(/(^|[\s,}])(:root)\s*\{/g)) {
      const open = cssStart + (r.index ?? 0) + r[0].length;
      const close = html.indexOf("}", open);
      if (close === -1 || close > cssStart + css.length) continue;
      blocks.push({ start: open, end: close });
    }
  }
  return blocks;
}

function declRe(name: string): RegExp {
  return new RegExp(`(^|[;{\\s])(${name.replace(/-/g, "\\-")})(\\s*:\\s*)([^;{}]*)`, "m");
}

/**
 * Sets --taste-* custom properties in the canvas's :root. A token already declared is rewritten in
 * the first :root that declares it; a new one is added to the :root holding the most --taste-* tokens.
 */
export function setRootTokensInHtml(
  html: string,
  tokens: Record<string, string>,
): { html: string; before: Record<string, string | undefined> } {
  const before: Record<string, string | undefined> = {};
  let out = html;
  for (const [name, value] of Object.entries(tokens)) {
    const blocks = rootBlocks(out);
    let done = false;
    for (const b of blocks) {
      const body = out.slice(b.start, b.end);
      const m = declRe(name).exec(body);
      if (!m) continue;
      before[name] = m[4].trim();
      const valueStart = b.start + (m.index ?? 0) + m[1].length + m[2].length + m[3].length;
      const valueEnd = valueStart + m[4].length;
      const trailing = m[4].match(/\s*$/)?.[0] ?? "";
      out = out.slice(0, valueStart) + value + trailing + out.slice(valueEnd);
      done = true;
      break;
    }
    if (done) continue;
    before[name] = undefined;
    if (blocks.length === 0) continue;
    const target = blocks.reduce((best, b) => {
      const n = (out.slice(b.start, b.end).match(/--taste-/g) ?? []).length;
      const bestN = (out.slice(best.start, best.end).match(/--taste-/g) ?? []).length;
      return n > bestN ? b : best;
    }, blocks[0]);
    const body = out.slice(target.start, target.end);
    const indent = body.match(/\n([ \t]+)--/)?.[1] ?? "    ";
    const closingWs = body.match(/\s*$/)?.[0] ?? "";
    const trimmed = body.replace(/\s*$/, "");
    const sep = trimmed === "" || trimmed.endsWith(";") ? "" : ";";
    out = out.slice(0, target.start) + `${trimmed}${sep}\n${indent}${name}: ${value};` + (closingWs || "\n") + out.slice(target.end);
  }
  return { html: out, before };
}

function applyListOverride(list: string[], added: string[], removed: string[]): string[] {
  const removedSet = new Set(removed.map((s) => s.trim().toLowerCase()));
  const kept = list.filter((s) => !removedSet.has(s.trim().toLowerCase()));
  for (const a of added) if (!kept.some((s) => s.trim().toLowerCase() === a.trim().toLowerCase())) kept.push(a);
  return kept;
}

/** Re-applies comment edits to a digest (used after a sync rebuilds digest.json). Returns the same object. */
export function applyOverridesToDigest(digest: VisualDigest, overrides: CommentOverrides): VisualDigest {
  const ds = digest.designSystem;
  if (!ds) return digest;
  Object.assign(ds.tokens, overrides.tokens);
  ds.rules = applyListOverride(ds.rules ?? [], overrides.rulesAdded, overrides.rulesRemoved);
  ds.avoid = applyListOverride(ds.avoid ?? [], overrides.avoidAdded, overrides.avoidRemoved);
  return digest;
}

/** Reads comments.json next to a digest and re-applies its overrides, if there are any. */
export function applyCommentOverrides(tasteDir: string, digest: VisualDigest): VisualDigest {
  if (!existsSync(commentsPath(tasteDir))) return digest;
  return applyOverridesToDigest(digest, readComments(tasteDir).overrides);
}

export interface TasteEdits {
  tokens?: Record<string, string>;
  rules?: { add?: string[]; remove?: string[] };
  avoid?: { add?: string[]; remove?: string[] };
}

function cleanLines(lines: unknown, what: string): string[] {
  if (lines === undefined) return [];
  if (!isStringArray(lines)) throw new Error(`${what} must be a list of strings.`);
  return lines.map((s) => s.trim()).filter((s) => {
    if (s.length > 300) throw new Error(`${what} lines are limited to 300 characters.`);
    return s.length > 0;
  });
}

/**
 * Applies token and rule edits to index.html and digest.json in one step, records them as overrides
 * (so a later sync keeps them) and, while a comment batch is open, on the batch.
 */
export function applyTasteEdits(tasteDir: string, edits: TasteEdits): TasteChange[] {
  const tokens = edits.tokens ?? {};
  for (const [k, v] of Object.entries(tokens)) {
    if (!TOKEN_NAME_RE.test(k)) throw new Error(`"${k}" is not a --taste-* token name.`);
    if (typeof v !== "string" || !TOKEN_VALUE_RE.test(v.trim())) throw new Error(`The value for ${k} is not a plain CSS value.`);
    tokens[k] = v.trim();
  }
  const rulesAdd = cleanLines(edits.rules?.add, "rules.add");
  const rulesRemove = cleanLines(edits.rules?.remove, "rules.remove");
  const avoidAdd = cleanLines(edits.avoid?.add, "avoid.add");
  const avoidRemove = cleanLines(edits.avoid?.remove, "avoid.remove");

  const canvasPath = join(tasteDir, "index.html");
  const digestPath = join(tasteDir, "digest.json");
  if (!existsSync(canvasPath)) throw new Error(`No canvas at ${canvasPath}.`);

  return mutate(tasteDir, (state) => {
    const changes: TasteChange[] = [];
    const html = readFileSync(canvasPath, "utf8");
    const set = setRootTokensInHtml(html, tokens);
    let digest: VisualDigest | null = null;
    if (existsSync(digestPath)) {
      try {
        digest = JSON.parse(readFileSync(digestPath, "utf8")) as VisualDigest;
      } catch {
        digest = null;
      }
    }
    for (const [name, after] of Object.entries(tokens)) {
      const before = set.before[name] ?? digest?.designSystem?.tokens[name];
      if (before === after) continue;
      changes.push({ kind: "token", name, ...(before !== undefined ? { before } : {}), after });
      state.overrides.tokens[name] = after;
    }
    const pushUnique = (list: string[], s: string) => {
      if (!list.some((x) => x.toLowerCase() === s.toLowerCase())) list.push(s);
    };
    const dropFrom = (list: string[], s: string) => list.filter((x) => x.toLowerCase() !== s.toLowerCase());
    for (const r of rulesAdd) {
      pushUnique(state.overrides.rulesAdded, r);
      state.overrides.rulesRemoved = dropFrom(state.overrides.rulesRemoved, r);
      changes.push({ kind: "rule", after: r, text: r });
    }
    for (const r of rulesRemove) {
      pushUnique(state.overrides.rulesRemoved, r);
      state.overrides.rulesAdded = dropFrom(state.overrides.rulesAdded, r);
      changes.push({ kind: "rule", before: r, text: r });
    }
    for (const r of avoidAdd) {
      pushUnique(state.overrides.avoidAdded, r);
      state.overrides.avoidRemoved = dropFrom(state.overrides.avoidRemoved, r);
      changes.push({ kind: "avoid", after: r, text: r });
    }
    for (const r of avoidRemove) {
      pushUnique(state.overrides.avoidRemoved, r);
      state.overrides.avoidAdded = dropFrom(state.overrides.avoidAdded, r);
      changes.push({ kind: "avoid", before: r, text: r });
    }

    if (set.html !== html) writeFileSync(canvasPath, set.html, "utf8");
    if (digest) {
      applyOverridesToDigest(digest, state.overrides);
      writeJsonAtomic(digestPath, digest);
    }
    if (state.batch) state.batch.changes.push(...changes);
    return changes;
  });
}

export interface ResolveInput {
  /** Comments to resolve; defaults to every comment the agent is working on. */
  ids?: string[];
  reply: string;
  outcome?: "applied" | "declined";
  /** Extra changes to show next to the token edits, such as piece edits made directly in index.html. */
  changes?: TasteChange[];
}

function pruneHistory(tasteDir: string, state: CommentsState): void {
  const dir = historyDir(tasteDir);
  while (state.history.length > MAX_HISTORY) {
    const old = state.history.shift();
    if (old && isSnapshotName(old.snapshot)) rmSync(join(dir, old.snapshot), { recursive: true, force: true });
  }
  const keep = new Set([...state.history.map((h) => h.snapshot), ...(state.batch ? [state.batch.snapshot] : [])]);
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) if (!keep.has(name)) rmSync(join(dir, name), { recursive: true, force: true });
}

function sanitizeChanges(list: unknown): TasteChange[] {
  if (!Array.isArray(list)) return [];
  const kinds = new Set(["token", "rule", "avoid", "piece", "note"]);
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 300) : undefined);
  return list
    .filter((c): c is Record<string, unknown> => !!c && typeof c === "object")
    .slice(0, 40)
    .map((c) => {
      const out: TasteChange = { kind: kinds.has(String(c.kind)) ? (c.kind as TasteChange["kind"]) : "note" };
      for (const key of ["name", "before", "after", "text"] as const) {
        const v = str(c[key]);
        if (v) out[key] = v;
      }
      return out;
    });
}

/**
 * Closes comments the agent worked on. Applied comments get the next board revision and the changes
 * recorded while they were open; when the batch has nothing left in progress it goes into history.
 */
export function resolveComments(tasteDir: string, input: ResolveInput): { revision: number; resolved: TasteComment[] } {
  const reply = typeof input.reply === "string" ? input.reply.trim().slice(0, MAX_REPLY_CHARS) : "";
  if (!reply) throw new Error("Say in a line what you changed (or why you did not).");
  const outcome = input.outcome ?? "applied";
  return mutate(tasteDir, (state) => {
    const wanted = input.ids && input.ids.length > 0 ? new Set(input.ids) : null;
    // Only claimed comments: they belong to a batch with a snapshot, so applying them can be undone.
    const targets = state.comments.filter((c) => c.status === "working" && (!wanted || wanted.has(c.id)));
    if (targets.length === 0) throw new Error("No comments in progress to resolve. Call taste_get_comments (with claim) first.");
    const now = new Date().toISOString();
    const extra = sanitizeChanges(input.changes);
    const recorded = state.batch?.changes ?? [];
    if (outcome === "applied") state.revision += 1;
    for (const c of targets) {
      c.status = outcome;
      c.reply = reply;
      c.resolvedAt = now;
      if (outcome === "applied") {
        c.revision = state.revision;
        c.changes = [...recorded, ...extra];
      }
    }
    const batch = state.batch;
    if (batch) {
      // Recorded changes go to the comments they were applied for; declining leaves them for the rest.
      if (outcome === "applied") batch.changes = [];
      const stillWorking = state.comments.some((c) => c.status === "working" && c.batch === batch.id);
      if (!stillWorking) {
        const applied = state.comments.filter((c) => c.batch === batch.id && c.status === "applied");
        if (applied.length > 0) {
          state.history.push({ revision: state.revision, snapshot: batch.snapshot, ids: applied.map((c) => c.id), at: now });
        }
        state.batch = null;
      }
    }
    pruneHistory(tasteDir, state);
    return { revision: state.revision, resolved: targets };
  });
}

/** Restores the board and digest from before the latest applied batch. */
export function undoLatest(tasteDir: string): { revision: number; reverted: string[] } {
  return mutate(tasteDir, (state) => {
    if (state.batch) throw new Error("Your agent is still working on comments; undo when it is done.");
    const last = state.history.pop();
    if (!last) throw new Error("Nothing to undo.");
    if (!isSnapshotName(last.snapshot)) throw new Error("The snapshot for that change is not valid.");
    const dir = join(historyDir(tasteDir), last.snapshot);
    if (!isRealDir(dir)) throw new Error("The snapshot for that change is missing.");
    for (const f of ["index.html", "digest.json"]) {
      const src = join(dir, f);
      if (existsSync(src)) copyFileSync(src, join(tasteDir, f));
    }
    try {
      const o = JSON.parse(readFileSync(join(dir, "overrides.json"), "utf8")) as CommentOverrides;
      state.overrides = { ...emptyOverrides(), ...o };
    } catch {
      // keep the current overrides if the snapshot has none
    }
    const ids = new Set(last.ids);
    for (const c of state.comments) if (ids.has(c.id) && c.status === "applied") c.status = "reverted";
    state.revision += 1;
    rmSync(dir, { recursive: true, force: true });
    return { revision: state.revision, reverted: last.ids };
  });
}
