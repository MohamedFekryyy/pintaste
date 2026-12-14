import { existsSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import type { PintasteConfig } from "../config.js";
import { fetchPinterestSource } from "../pinterest/source.js";
import { defaultSlugForTarget, isPinterestInput, resolvePinterestInput, toSafeSlug } from "../pinterest/url.js";
import type {
  FetchImpl,
  LiveSyncStatus,
  NormalizedPin,
  ParsedTasteCanvas,
  RefreshMode,
  VisualDigest,
} from "../types.js";
import { clearActivity, finishSync, setActivity } from "./activity.js";
import { analyzeCollectionVisuals } from "./analyzer.js";
import { parseTasteCanvas, writeTasteCanvasDirectory } from "./canvas.js";
import { applyCommentOverrides, hasAppliedComments } from "./comments.js";
import { downloadAndStitchContactSheet } from "./contact-sheet.js";
import type { CanvasOpenPolicy, CanvasOpenResult } from "./open.js";
import {
  listAllSyncedCollections,
  loadCollectionData,
  readGlobalRegistry,
  registerCollectionGlobally,
  resolveCollectionPaths,
  upsertProjectBinding,
  writeJsonAtomic,
  type ResolvedCollectionPaths,
} from "./store.js";
import { computePinSignature, makeEmptyVisualDigest, syncPinterestSource } from "./sync.js";

export interface PinDiffResult {
  newPins: Array<{ id: string; title: string; url: string }>;
  removedPinsCount: number;
}

export function diffPins(oldPins: NormalizedPin[], newPins: NormalizedPin[]): PinDiffResult {
  const oldIds = new Set(oldPins.map((p) => p.id));
  const newIds = new Set(newPins.map((p) => p.id));

  const added = newPins
    .filter((p) => !oldIds.has(p.id))
    .map((p) => ({ id: p.id, title: p.title || p.id, url: p.url }));
  const removedPinsCount = oldPins.filter((p) => !newIds.has(p.id)).length;

  return { newPins: added, removedPinsCount };
}

export function isDigestStale(
  digest: VisualDigest,
  ttlSeconds: number,
  nowMs: number = Date.now(),
): boolean {
  if (ttlSeconds <= 0) return true;
  const stamp = digest.lastCheckedAt ?? digest.fetchedAt;
  const parsed = Date.parse(stamp);
  if (Number.isNaN(parsed)) return true;
  return nowMs - parsed >= ttlSeconds * 1000;
}

export function resolveDefaultSlug(
  pintasteHome: string,
  projectDir: string = process.cwd(),
): string | null {
  const listing = listAllSyncedCollections(pintasteHome, projectDir);
  if (listing.projectBindings.length > 0) {
    return listing.projectBindings[0].slug;
  }
  const projectLocal = listing.collections.find((c) => c.scope === "project");
  if (projectLocal) return projectLocal.slug;
  if (listing.profileSlug) return listing.profileSlug;
  return listing.collections[0]?.slug ?? null;
}

export interface EnsureFreshOptions {
  config: PintasteConfig;
  projectDir?: string;
  refresh?: RefreshMode;
  limit?: number;
  accessToken?: string;
  fetchImpl?: FetchImpl;
  preloadedBuffers?: Map<string, Buffer>;
  bindProjectIfNew?: boolean;
  /** Passed to the zero-setup first sync so a newly created canvas can be opened. */
  open?: CanvasOpenPolicy;
}

export interface EnsureFreshResult {
  slug: string;
  paths: ResolvedCollectionPaths;
  digest: VisualDigest | null;
  canvas: ParsedTasteCanvas | null;
  liveStatus: LiveSyncStatus;
  /** Present only when this call created the collection through a first sync. */
  canvasOpen?: CanvasOpenResult;
}

export async function ensureFreshCollection(
  slugOrUrl: string | undefined,
  options: EnsureFreshOptions,
): Promise<EnsureFreshResult> {
  const projectDir = resolve(options.projectDir ?? process.cwd());
  const mode: RefreshMode = options.refresh ?? "auto";
  const fetchImpl = options.fetchImpl ?? fetch;
  const rawTarget = slugOrUrl?.trim();

  let targetSlug: string | null = null;
  let explicitUrl: string | undefined;
  let explicitUsername: string | undefined;

  if (!rawTarget) {
    targetSlug = resolveDefaultSlug(options.config.pintasteHome, projectDir);
    if (!targetSlug) {
      throw new Error(
        "No synced Pinterest collection or profile found. Pass a Pinterest URL (e.g. `pintaste sync <url>`) or link a board to this project.",
      );
    }
  } else if (isPinterestInput(rawTarget)) {
    const parsed = await resolvePinterestInput(rawTarget, fetchImpl);
    targetSlug = defaultSlugForTarget(parsed);
    explicitUrl = parsed.canonicalUrl;
    if ("username" in parsed) explicitUsername = parsed.username;
  } else {
    targetSlug = rawTarget;
  }

  let resolved = resolveCollectionPaths(targetSlug, options.config.pintasteHome, projectDir);

  // Disambiguate when two different Pinterest users share the same board slug
  if (resolved && explicitUrl) {
    const existingData = loadCollectionData(resolved);
    const existingUrl = existingData.digest?.sourceUrl;
    const norm = (u: string) => u.trim().toLowerCase().replace(/\/+$/, "");
    if (existingUrl && norm(existingUrl) !== norm(explicitUrl) && explicitUsername) {
      targetSlug = toSafeSlug(`${explicitUsername}-${targetSlug}`);
      resolved = resolveCollectionPaths(targetSlug, options.config.pintasteHome, projectDir);
    }
  }

  // Zero-setup URL path: sync immediately if not cached yet
  if (!resolved) {
    if (!explicitUrl) {
      throw new Error(
        `Collection "${targetSlug}" not found. Pass a Pinterest URL directly or run \`pintaste list\`.`,
      );
    }
    const synced = await syncPinterestSource(explicitUrl, {
      config: options.config,
      slug: targetSlug,
      limit: options.limit,
      projectDir,
      bindProject: options.bindProjectIfNew ?? false,
      accessToken: options.accessToken,
      fetchImpl,
      preloadedBuffers: options.preloadedBuffers,
      open: options.open,
    });
    const freshResolved = resolveCollectionPaths(
      synced.slug,
      options.config.pintasteHome,
      projectDir,
    )!;
    return {
      slug: synced.slug,
      paths: freshResolved,
      digest: synced.digest,
      canvas: synced.canvas,
      canvasOpen: synced.canvasOpen,
      liveStatus: {
        mode,
        checked: true,
        changed: true,
        stale: false,
        lastCheckedAt: synced.digest.lastCheckedAt ?? synced.digest.fetchedAt,
        newPinsCount: synced.digest.pins.length,
        removedPinsCount: 0,
        newPins: synced.digest.pins.map((p) => ({ id: p.id, title: p.title, url: p.url })),
      },
    };
  }

  const { digest, canvas } = loadCollectionData(resolved);
  const nowIso = new Date().toISOString();

  if (!digest || !digest.sourceUrl) {
    return {
      slug: resolved.slug,
      paths: resolved,
      digest,
      canvas,
      liveStatus: {
        mode,
        checked: false,
        changed: false,
        stale: false,
        lastCheckedAt: digest?.lastCheckedAt ?? digest?.fetchedAt ?? nowIso,
        newPinsCount: 0,
        removedPinsCount: 0,
        newPins: [],
      },
    };
  }

  const stale = isDigestStale(digest, options.config.ttlSeconds);
  const shouldCheck = mode === "force" || (mode === "auto" && stale);

  if (!shouldCheck) {
    return {
      slug: resolved.slug,
      paths: resolved,
      digest,
      canvas,
      liveStatus: {
        mode,
        checked: false,
        changed: false,
        stale: false,
        lastCheckedAt: digest.lastCheckedAt ?? digest.fetchedAt,
        newPinsCount: 0,
        removedPinsCount: 0,
        newPins: [],
      },
    };
  }

  try {
    const rawLimit = options.limit ?? digest.sampleLimit ?? (digest.sampledCount || 16);
    const limit = Math.min(25, Math.max(1, Math.floor(Number.isFinite(rawLimit) ? rawLimit : 16)));
    const latestCollection = await fetchPinterestSource(digest.sourceUrl, {
      slug: resolved.slug,
      limit,
      accessToken: options.accessToken,
      config: options.config,
      fetchImpl,
    });

    const sampledNewPins = latestCollection.pins.slice(0, limit);
    const oldSig = digest.pinSignature ?? computePinSignature(digest.pins);
    const newSig = computePinSignature(sampledNewPins);
    const sheetMissing = digest.sampledCount > 0 && !existsSync(resolved.sheetPath);

    if (oldSig === newSig && !sheetMissing) {
      const updatedDigest: VisualDigest = {
        ...digest,
        sampleLimit: limit,
        lastCheckedAt: nowIso,
        pinSignature: newSig,
        pinCount: latestCollection.pinCount,
      };
      // Re-apply comment edits: one may have landed while Pinterest was being checked.
      applyCommentOverrides(resolved.tasteDir, updatedDigest);
      writeJsonAtomic(resolved.digestPath, updatedDigest);

      const reg = readGlobalRegistry(options.config.pintasteHome);
      if (reg.collections[resolved.slug]) {
        registerCollectionGlobally(options.config.pintasteHome, {
          ...reg.collections[resolved.slug],
          lastCheckedAt: nowIso,
          pinSignature: newSig,
          pinCount: latestCollection.pinCount,
        });
      }

      return {
        slug: resolved.slug,
        paths: resolved,
        digest: updatedDigest,
        canvas,
        liveStatus: {
          mode,
          checked: true,
          changed: false,
          stale: false,
          lastCheckedAt: nowIso,
          newPinsCount: 0,
          removedPinsCount: 0,
          newPins: [],
        },
      };
    }

    // Pins changed (or missing moodboard needs re-stitch): preserve refined index.html
    const pinDiff = diffPins(digest.pins, sampledNewPins);
    setActivity(resolved.tasteDir, "updating", {
      step: "download",
      pinCount: latestCollection.pinCount,
      sampledCount: sampledNewPins.length,
    });
    let newDigest: VisualDigest;
    let sheetBuffer: Buffer | undefined;
    let sheetWidth: number | undefined;
    let sheetHeight: number | undefined;

    if (sampledNewPins.length === 0) {
      newDigest = makeEmptyVisualDigest({ ...latestCollection, slug: resolved.slug });
      newDigest.sampleLimit = limit;
      newDigest.lastCheckedAt = nowIso;
      if (existsSync(resolved.sheetPath)) {
        rmSync(resolved.sheetPath, { force: true });
      }
      const pinsDir = join(resolved.tasteDir, ".pins");
      if (existsSync(pinsDir)) {
        rmSync(pinsDir, { recursive: true, force: true });
      }
    } else {
      const sheet = await downloadAndStitchContactSheet(latestCollection.pins, {
        limit,
        fetchImpl,
        preloadedBuffers: options.preloadedBuffers,
        pinsDir: `${resolved.tasteDir}/.pins`,
      });
      sheetBuffer = sheet.sheetBuffer;
      sheetWidth = sheet.width;
      sheetHeight = sheet.height;
      setActivity(resolved.tasteDir, "updating", { step: "measure" });
      newDigest = await analyzeCollectionVisuals(
        { ...latestCollection, slug: resolved.slug },
        sheet.downloaded,
      );
      newDigest.sampleLimit = limit;
      newDigest.lastCheckedAt = nowIso;
      newDigest.pinSignature = newSig;
    }

    // Comments people applied to a starter canvas protect it just like a refined one.
    const isRefined = canvas?.status === "refined" || hasAppliedComments(resolved.tasteDir);
    setActivity(resolved.tasteDir, "updating", { step: "write" });
    writeTasteCanvasDirectory(resolved.tasteDir, newDigest, {
      force: !isRefined,
      sheetBuffer,
      sheetWidth,
      sheetHeight,
    });

    const newCanvas = parseTasteCanvas(resolved.canvasPath);
    const oldGround = digest.palette.find((s) => s.roleHint === "ground")?.hex;
    const newGround = newDigest.palette.find((s) => s.roleHint === "ground")?.hex;
    const oldAccent = digest.palette.find((s) => s.roleHint === "accent")?.hex;
    const newAccent = newDigest.palette.find((s) => s.roleHint === "accent")?.hex;
    const paletteShifted = oldGround !== newGround || oldAccent !== newAccent;

    const canvasDriftNote =
      isRefined && (pinDiff.newPins.length > 0 || paletteShifted)
        ? `Refined index.html was preserved while source.jpg and digest.json updated (${pinDiff.newPins.length} new pin(s)${paletteShifted ? ", palette shifted" : ""}). Review moodboard & update canvas pieces if needed.`
        : undefined;

    registerCollectionGlobally(
      options.config.pintasteHome,
      {
        slug: resolved.slug,
        name: newDigest.name,
        kind: newDigest.kind,
        sourceUrl: newDigest.sourceUrl,
        tasteDir: resolved.tasteDir,
        syncedAt: newDigest.fetchedAt,
        lastCheckedAt: nowIso,
        pinSignature: newSig,
        pinCount: newDigest.pinCount,
        sampledCount: newDigest.sampledCount,
        polarity: newDigest.polarity,
        status: newCanvas?.status ?? "starter",
        feels: newCanvas?.feels,
      },
      newDigest.kind === "profile",
    );

    if (resolved.scope === "project") {
      upsertProjectBinding(projectDir, {
        slug: resolved.slug,
        sourceUrl: newDigest.sourceUrl,
        kind: newDigest.kind,
        tasteDir: resolved.tasteDir,
        syncedAt: newDigest.fetchedAt,
      });
    }

    finishSync(resolved.tasteDir, {
      kind: "updated",
      newPins: pinDiff.newPins.length,
      pinCount: newDigest.pinCount,
    });

    return {
      slug: resolved.slug,
      paths: resolved,
      digest: newDigest,
      canvas: newCanvas,
      liveStatus: {
        mode,
        checked: true,
        changed: true,
        stale: false,
        lastCheckedAt: nowIso,
        newPinsCount: pinDiff.newPins.length,
        removedPinsCount: pinDiff.removedPinsCount,
        newPins: pinDiff.newPins,
        paletteShifted,
        canvasDriftNote,
      },
    };
  } catch (err) {
    clearActivity(resolved.tasteDir, "updating");
    return {
      slug: resolved.slug,
      paths: resolved,
      digest,
      canvas,
      liveStatus: {
        mode,
        checked: true,
        changed: false,
        stale: true,
        lastCheckedAt: digest.lastCheckedAt ?? digest.fetchedAt,
        newPinsCount: 0,
        removedPinsCount: 0,
        newPins: [],
        error: err instanceof Error ? err.message : String(err),
      },
    };
  }
}
