import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeJsonAtomic } from "./store.js";

/**
 * What is happening to a board right now, so the open board can say so as it happens. Syncs and the
 * agent-facing tools write taste/<slug>/.activity.json; the board server reads it. It is a dotfile, so
 * the board server never serves it, and it is gitignored.
 */

export const ACTIVITY_FILE = ".activity.json";

/** reading: first sync is building the board. updating: a re-sync from Pinterest. refining: an agent is rewriting the starter. */
export type ActivityKind = "reading" | "updating" | "refining";

/** The steps a sync goes through, in order. */
export const SYNC_STEPS = ["fetch", "download", "measure", "write"] as const;
export type SyncStep = (typeof SYNC_STEPS)[number];

export interface CurrentActivity {
  kind: ActivityKind;
  step?: SyncStep;
  pinCount?: number;
  sampledCount?: number;
  startedAt: string;
  updatedAt: string;
}

export interface LastActivity {
  kind: "created" | "updated";
  newPins: number;
  pinCount: number;
  at: string;
}

export interface ActivityState {
  current: CurrentActivity | null;
  last: LastActivity | null;
}

/** A sync that has not written for this long has died; an agent that has not finished refining by then has moved on. */
const STALE_MS: Record<ActivityKind, number> = { reading: 5 * 60_000, updating: 5 * 60_000, refining: 30 * 60_000 };

const empty = (): ActivityState => ({ current: null, last: null });

export function readActivity(tasteDir: string, now = Date.now()): ActivityState {
  const file = join(tasteDir, ACTIVITY_FILE);
  if (!existsSync(file)) return empty();
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<ActivityState>;
    const state: ActivityState = { current: raw.current ?? null, last: raw.last ?? null };
    if (state.current) {
      const age = now - Date.parse(state.current.updatedAt);
      if (!Number.isFinite(age) || age > STALE_MS[state.current.kind]) state.current = null;
    }
    return state;
  } catch {
    return empty();
  }
}

function write(tasteDir: string, state: ActivityState): void {
  ensureActivityIgnored(tasteDir);
  writeJsonAtomic(join(tasteDir, ACTIVITY_FILE), state);
}

/** Record that something started (or moved to its next step). Never throws: status is a courtesy. */
export function setActivity(
  tasteDir: string,
  kind: ActivityKind,
  detail: { step?: SyncStep; pinCount?: number; sampledCount?: number } = {},
): void {
  try {
    const prev = readActivity(tasteDir);
    const now = new Date().toISOString();
    const startedAt = prev.current?.kind === kind ? prev.current.startedAt : now;
    write(tasteDir, { current: { ...prev.current, kind, ...detail, startedAt, updatedAt: now }, last: prev.last });
  } catch {
    // a read-only taste folder must not break a sync
  }
}

/** Record that a sync finished: clears the current activity and leaves what changed for the board to mention. */
export function finishSync(tasteDir: string, last: Omit<LastActivity, "at">): void {
  try {
    write(tasteDir, { current: null, last: { ...last, at: new Date().toISOString() } });
  } catch {
    // see setActivity
  }
}

/** Clear the current activity if it is of this kind (a failed sync, or a refine that ended). */
export function clearActivity(tasteDir: string, kind: ActivityKind): void {
  try {
    const prev = readActivity(tasteDir);
    if (prev.current?.kind !== kind) return;
    write(tasteDir, { current: null, last: prev.last });
  } catch {
    // see setActivity
  }
}

/** Remove the activity file entirely (used when a test or tool wants a clean slate). */
export function resetActivity(tasteDir: string): void {
  rmSync(join(tasteDir, ACTIVITY_FILE), { force: true });
}

function ensureActivityIgnored(tasteDir: string): void {
  const ignore = join(tasteDir, ".gitignore");
  if (!existsSync(ignore)) return; // the canvas writer creates it with .activity.json included
  const current = readFileSync(ignore, "utf8");
  if (current.split(/\r?\n/).some((l) => l.trim() === ACTIVITY_FILE)) return;
  writeFileSync(ignore, `${current}${current && !current.endsWith("\n") ? "\n" : ""}${ACTIVITY_FILE}\n`, "utf8");
}
