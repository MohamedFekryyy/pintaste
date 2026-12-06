import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import type { PintasteConfig } from "../config.js";
import { fetchPinterestSource } from "../pinterest/source.js";
import type { FetchImpl, NormalizedPin, ParsedTasteCanvas, VisualDigest } from "../types.js";
import { analyzeCollectionVisuals } from "./analyzer.js";
import { parseTasteCanvas, writeTasteCanvasDirectory } from "./canvas.js";
import { downloadAndStitchContactSheet } from "./contact-sheet.js";
import { registerCollectionGlobally, upsertProjectBinding } from "./store.js";

export function computePinSignature(pins: NormalizedPin[]): string {
  const payload = pins.map((p) => `${p.id}:${p.imageUrl}`).join("|");
  return createHash("sha256").update(payload).digest("hex").slice(0, 16);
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
}

export interface SyncSourceResult {
  slug: string;
  tasteDir: string;
  canvasPath: string;
  sheetPath: string;
  digestPath: string;
  createdStarter: boolean;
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

  const sheet = await downloadAndStitchContactSheet(collection.pins, {
    limit: options.limit ?? 16,
    fetchImpl: options.fetchImpl,
    preloadedBuffers: options.preloadedBuffers,
    pinsDir,
  });

  const digest = await analyzeCollectionVisuals(collection, sheet.downloaded);
  const checkedAt = new Date().toISOString();
  digest.lastCheckedAt = checkedAt;
  digest.pinSignature = computePinSignature(collection.pins.slice(0, options.limit ?? 16));

  const existingCanvas = parseTasteCanvas(join(tasteDir, "index.html"));
  const preserveRefinedOnly = options.force
    ? true
    : existingCanvas?.status !== "refined";

  const { canvasPath, createdStarter } = writeTasteCanvasDirectory(tasteDir, digest, {
    force: preserveRefinedOnly,
    sheetBuffer: sheet.sheetBuffer,
    sheetWidth: sheet.width,
    sheetHeight: sheet.height,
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

  return {
    slug: digest.slug,
    tasteDir,
    canvasPath,
    sheetPath: join(tasteDir, "source.jpg"),
    digestPath: join(tasteDir, "digest.json"),
    createdStarter,
    digest,
    canvas,
  };
}
