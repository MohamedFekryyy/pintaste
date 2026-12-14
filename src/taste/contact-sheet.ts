import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp, { type OverlayOptions } from "sharp";
import type { FetchImpl, NormalizedPin } from "../types.js";
import { toSafeSlug } from "../pinterest/url.js";

export interface DownloadedPinImage {
  pin: NormalizedPin;
  index: number;
  buffer: Buffer;
  filename: string;
}

export interface ContactSheetOptions {
  limit?: number;
  cols?: number;
  cellSize?: number;
  gap?: number;
  fetchImpl?: FetchImpl;
  /** Optional preloaded buffers keyed by pin.id (primarily for unit tests). */
  preloadedBuffers?: Map<string, Buffer>;
  pinsDir?: string;
}

export interface ContactSheetResult {
  sheetBuffer: Buffer;
  width: number;
  height: number;
  downloaded: DownloadedPinImage[];
}

const ALLOWED_IMAGE_HOST_RE = /^(?:[a-z0-9-]+\.)*(?:pinimg\.com|pinterest\.com)$/i;

function isAllowedImageUrl(rawUrl: string, strictPinterestHost: boolean): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (strictPinterestHost) {
    return parsed.protocol === "https:" && ALLOWED_IMAGE_HOST_RE.test(parsed.hostname);
  }
  return parsed.protocol === "https:" || parsed.protocol === "http:";
}

async function fetchImageBuffer(
  url: string,
  fetchImpl: FetchImpl,
  strictPinterestHost: boolean,
  timeoutMs = 12_000,
): Promise<Buffer | null> {
  if (!isAllowedImageUrl(url, strictPinterestHost)) {
    return null;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      },
    });
    if (!res.ok) return null;
    if (res.url && !isAllowedImageUrl(res.url, strictPinterestHost)) {
      return null;
    }
    const arr = await res.arrayBuffer();
    if (arr.byteLength < 64) return null;
    return Buffer.from(arr);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function makeIndexBadgeSvg(label: string): Buffer {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="24" viewBox="0 0 44 24">
  <rect x="0" y="0" width="44" height="24" rx="5" fill="#111111" fill-opacity="0.78"/>
  <text x="22" y="16" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="600" fill="#f4f4f5" text-anchor="middle">${label}</text>
</svg>`;
  return Buffer.from(svg, "utf8");
}

interface WorkerCandidate {
  pin: NormalizedPin;
  buffer: Buffer;
  tile: Buffer;
}

export async function downloadAndStitchContactSheet(
  pins: NormalizedPin[],
  options: ContactSheetOptions = {},
): Promise<ContactSheetResult> {
  const rawLimit =
    typeof options.limit === "number" && Number.isFinite(options.limit)
      ? Math.floor(options.limit)
      : 16;
  const limit = Math.min(25, Math.max(1, rawLimit));
  const selected = pins.slice(0, limit);
  const strictPinterestHost = !options.fetchImpl;
  const fetchImpl = options.fetchImpl ?? fetch;
  const cellSize = options.cellSize ?? 360;
  const gap = options.gap ?? 16;

  const concurrency = 5;
  const candidates: Array<WorkerCandidate | null> = new Array(selected.length).fill(null);

  let cursor = 0;
  async function worker(): Promise<void> {
    while (cursor < selected.length) {
      const idx = cursor++;
      const pin = selected[idx];
      let buf = options.preloadedBuffers?.get(pin.id) ?? null;
      if (!buf) {
        buf = await fetchImageBuffer(pin.imageUrl, fetchImpl, strictPinterestHost);
        if (!buf && pin.thumbUrl && pin.thumbUrl !== pin.imageUrl) {
          buf = await fetchImageBuffer(pin.thumbUrl, fetchImpl, strictPinterestHost);
        }
      }
      if (!buf) continue;
      // Fully decode/render tile here so truncated or corrupt images are skipped cleanly
      try {
        const tile = await sharp(buf)
          .rotate()
          .resize(cellSize, cellSize, { fit: "cover", position: "centre" })
          .toBuffer();
        candidates[idx] = { pin, buffer: buf, tile };
      } catch {
        continue;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, selected.length) }, () => worker()));

  const valid = candidates.filter((r): r is WorkerCandidate => r !== null);
  if (valid.length === 0) {
    throw new Error("Failed to download any valid pin images to build the moodboard contact sheet.");
  }

  // Assign dense sequential indices AFTER filtering so badge 01 on source.jpg always matches .pins/01-*.jpg
  const downloaded: DownloadedPinImage[] = valid.map((item, i) => {
    const num = String(i + 1).padStart(2, "0");
    const filename = `${num}-${toSafeSlug(item.pin.id).slice(0, 24)}.jpg`;
    return { pin: item.pin, index: i + 1, buffer: item.buffer, filename };
  });

  if (options.pinsDir) {
    mkdirSync(options.pinsDir, { recursive: true });
    if (existsSync(options.pinsDir)) {
      for (const existingFile of readdirSync(options.pinsDir)) {
        if (existingFile.endsWith(".jpg")) {
          rmSync(join(options.pinsDir, existingFile), { force: true });
        }
      }
    }
    for (const item of downloaded) {
      try {
        const normalized = await sharp(item.buffer)
          .rotate()
          .resize({ width: 900, height: 900, fit: "inside", withoutEnlargement: true })
          .jpeg({ quality: 88 })
          .toBuffer();
        writeFileSync(join(options.pinsDir, item.filename), normalized);
      } catch {
        // non-fatal for individual pin write
      }
    }
  }

  const cols = options.cols ?? Math.min(4, downloaded.length);
  const rows = Math.ceil(downloaded.length / cols);

  const width = cols * cellSize + (cols + 1) * gap;
  const height = rows * cellSize + (rows + 1) * gap;

  const composites: OverlayOptions[] = [];
  for (let i = 0; i < valid.length; i++) {
    const item = valid[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const left = gap + col * (cellSize + gap);
    const top = gap + row * (cellSize + gap);

    const label = String(i + 1).padStart(2, "0");
    const badge = makeIndexBadgeSvg(label);

    composites.push({ input: item.tile, left, top });
    composites.push({ input: badge, left: left + 10, top: top + 10 });
  }

  const sheetBuffer = await sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 20, g: 20, b: 22 },
    },
  })
    .composite(composites)
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer();

  return {
    sheetBuffer,
    width,
    height,
    downloaded,
  };
}
