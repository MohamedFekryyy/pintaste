import { createHash } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import type { PintasteConfig } from "../config.js";
import { fetchPinterestSource } from "../pinterest/source.js";
import type { FetchImpl, NormalizedCollection, NormalizedPin, ParsedTasteCanvas, VisualDigest } from "../types.js";
import { analyzeCollectionVisuals } from "./analyzer.js";
import { parseTasteCanvas, writeTasteCanvasDirectory } from "./canvas.js";
import { hasAppliedComments } from "./comments.js";
import { downloadAndStitchContactSheet } from "./contact-sheet.js";
import { clearActivity, finishSync, setActivity } from "./activity.js";
import { openBoardIfWanted } from "./board-client.js";
import type { CanvasOpenPolicy, CanvasOpenResult } from "./open.js";
import { registerCollectionGlobally, upsertProjectBinding } from "./store.js";

function normalizePositiveLimit(raw: number | undefined, fallback = 16): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return fallback;
  return Math.min(25, Math.max(1, Math.floor(raw)));
}

export function computePinSignature(pins: NormalizedPin[]): string {
  if (pins.length === 0) return "empty";
  const payload = pins.map((p) => `${p.id}:${p.imageUrl}`).join("|");
  return createHash("sha256").update(payload).digest("hex").slice(0, 16);
}

export function makeEmptyVisualDigest(collection: NormalizedCollection): VisualDigest {
  return {
    slug: collection.slug,
    name: collection.name,
    sourceUrl: collection.sourceUrl,
    kind: collection.kind,
    pinCount: collection.pinCount,
    sampledCount: 0,
    fetchedAt: collection.fetchedAt,
    lastCheckedAt: new Date().toISOString(),
    pinSignature: "empty",
    polarity: "mixed",
    avgLuminance: 0.5,
    avgChroma: 0,
    warmth: "neutral",
    aspectProfile: { portrait: 0, square: 0, landscape: 0 },
    palette: [],
    topDomains: [],
    pins: [],
    childBoards: collection.childBoards,
  };
}

export interface SyncSourceOptions {
  config: PintasteConfig;
  slug?: string;
  limit?: number;
  outDir?: string;
  projectDir?: string;
  bindProject?: boolean;
  force?: boolean;
  useV5?: boolean;
  accessToken?: string;
  fetchImpl?: FetchImpl;
  preloadedBuffers?: Map<string, Buffer>;
  /**
   * When set, a board this sync creates is opened in the default browser per the policy: on the local
   * board server as soon as the pins are known, so the page shows the board being read and then the board.
   */
  open?: CanvasOpenPolicy;
}

export interface SyncSourceResult {
  slug: string;
  tasteDir: string;
  canvasPath: string;
  sheetPath: string;
  digestPath: string;
  createdStarter: boolean;
  /** True when taste/<slug>/index.html did not exist before this sync. */
  canvasCreated: boolean;
  canvasOpen: CanvasOpenResult;
  digest: VisualDigest;
  canvas: ParsedTasteCanvas | null;
}

export async function syncPinterestSource(
  input: string,
  options: SyncSourceOptions,
): Promise<SyncSourceResult> {
  const collection = await fetchPinterestSource(input, {
    slug: options.slug,
    limit: options.limit,
    useV5: options.useV5,
    accessToken: options.accessToken,
    config: options.config,
    fetchImpl: options.fetchImpl,
  });

  const baseTasteRoot = options.outDir
    ? resolve(options.outDir)
    : options.bindProject && options.projectDir
      ? join(resolve(options.projectDir), "taste")
      : join(options.config.pintasteHome, "taste");

  const tasteDir = join(baseTasteRoot, collection.slug);
  const pinsDir = join(tasteDir, ".pins");
  const checkedAt = new Date().toISOString();
  const canvasCreated = !existsSync(join(tasteDir, "index.html"));
  const effectiveLimit = normalizePositiveLimit(options.limit, 16);
  const activityKind = canvasCreated ? "reading" : "updating";
  const previousPinIds = readPreviousPinIds(tasteDir);
  const sampled = Math.min(effectiveLimit, collection.pins.length);

  // Tell an open board (or the one about to open) what is happening, step by step.
  setActivity(tasteDir, activityKind, { step: "download", pinCount: collection.pins.length, sampledCount: sampled });
  let canvasOpen: CanvasOpenResult | undefined;
  if (canvasCreated && options.open) {
    canvasOpen = await openBoardIfWanted({
      home: options.config.pintasteHome,
      slug: collection.slug,
      tasteDir,
      created: true,
      policy: options.open,
      fallbackToFile: false,
    });
    // The server could not show the board while it is read: open the file once it is written instead.
    if (!canvasOpen.opened && canvasOpen.reason.startsWith("board server unavailable")) canvasOpen = undefined;
  }

  try {
    return await buildBoard();
  } catch (err) {
    clearActivity(tasteDir, activityKind);
    throw err;
  }

  async function buildBoard(): Promise<SyncSourceResult> {
    let digest: VisualDigest;
    let sheetBuffer: Buffer | undefined;
    let sheetWidth: number | undefined;
    let sheetHeight: number | undefined;

    if (collection.pins.length === 0) {
      digest = makeEmptyVisualDigest(collection);
      digest.sampleLimit = effectiveLimit;
      digest.lastCheckedAt = checkedAt;
      if (existsSync(join(tasteDir, "source.jpg"))) {
        rmSync(join(tasteDir, "source.jpg"), { force: true });
      }
      if (existsSync(pinsDir)) {
        rmSync(pinsDir, { recursive: true, force: true });
      }
    } else {
      const sheet = await downloadAndStitchContactSheet(collection.pins, {
        limit: effectiveLimit,
        fetchImpl: options.fetchImpl,
        preloadedBuffers: options.preloadedBuffers,
        pinsDir,
      });
      sheetBuffer = sheet.sheetBuffer;
      sheetWidth = sheet.width;
      sheetHeight = sheet.height;
      setActivity(tasteDir, activityKind, { step: "measure" });
      digest = await analyzeCollectionVisuals(collection, sheet.downloaded);
      digest.sampleLimit = effectiveLimit;
      digest.lastCheckedAt = checkedAt;
      digest.pinSignature = computePinSignature(collection.pins.slice(0, effectiveLimit));
    }

    const existingCanvas = parseTasteCanvas(join(tasteDir, "index.html"));
    // A refined canvas, or one that comments have changed, is kept unless --force asks for a fresh starter.
    const preserveRefinedOnly = options.force
      ? true
      : existingCanvas?.status !== "refined" && !hasAppliedComments(tasteDir);

    setActivity(tasteDir, activityKind, { step: "write" });
    const { canvasPath, createdStarter } = writeTasteCanvasDirectory(tasteDir, digest, {
      force: preserveRefinedOnly,
      sheetBuffer,
      sheetWidth,
      sheetHeight,
    });

    const canvas = parseTasteCanvas(canvasPath);

    registerCollectionGlobally(
      options.config.pintasteHome,
      {
        slug: digest.slug,
        name: digest.name,
        kind: digest.kind,
        sourceUrl: digest.sourceUrl,
        tasteDir,
        syncedAt: digest.fetchedAt,
        lastCheckedAt: checkedAt,
        pinSignature: digest.pinSignature,
        pinCount: digest.pinCount,
        sampledCount: digest.sampledCount,
        polarity: digest.polarity,
        status: canvas?.status ?? "starter",
        feels: canvas?.feels,
      },
      digest.kind === "profile",
    );

    if (options.bindProject && options.projectDir) {
      upsertProjectBinding(options.projectDir, {
        slug: digest.slug,
        sourceUrl: digest.sourceUrl,
        kind: digest.kind,
        tasteDir,
        syncedAt: digest.fetchedAt,
      });
    }

    finishSync(tasteDir, {
      kind: canvasCreated ? "created" : "updated",
      newPins: previousPinIds ? digest.pins.filter((p) => !previousPinIds.has(p.id)).length : 0,
      pinCount: digest.pinCount,
    });

    canvasOpen ??= await openBoardIfWanted({
      home: options.config.pintasteHome,
      slug: digest.slug,
      tasteDir,
      created: canvasCreated,
      policy: options.open,
    });

    return {
      slug: digest.slug,
      tasteDir,
      canvasPath,
      sheetPath: join(tasteDir, "source.jpg"),
      digestPath: join(tasteDir, "digest.json"),
      createdStarter,
      canvasCreated,
      canvasOpen,
      digest,
      canvas,
    };
  }
}

/** Pin ids from the board as it was before this sync, to say how many are new. */
function readPreviousPinIds(tasteDir: string): Set<string> | null {
  try {
    const digest = JSON.parse(readFileSync(join(tasteDir, "digest.json"), "utf8")) as { pins?: Array<{ id?: string }> };
    return new Set((digest.pins ?? []).map((p) => String(p.id)));
  } catch {
    return null;
  }
}
