import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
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

async function fetchImageBuffer(
  url: string,
  fetchImpl: FetchImpl,
  timeoutMs = 12_000,
): Promise<Buffer | null> {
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

export async function downloadAndStitchContactSheet(
  pins: NormalizedPin[],
  options: ContactSheetOptions = {},
): Promise<ContactSheetResult> {
  const limit = Math.min(25, Math.max(1, options.limit ?? 16));
  const selected = pins.slice(0, limit);
  const fetchImpl = options.fetchImpl ?? fetch;

  const concurrency = 5;
  const results: Array<DownloadedPinImage | null> = new Array(selected.length).fill(null);

  let cursor = 0;
  async function worker(): Promise<void> {
    while (cursor < selected.length) {
      const idx = cursor++;
      const pin = selected[idx];
      let buf = options.preloadedBuffers?.get(pin.id) ?? null;
      if (!buf) {
        buf = await fetchImageBuffer(pin.imageUrl, fetchImpl);
        if (!buf && pin.thumbUrl && pin.thumbUrl !== pin.imageUrl) {
          buf = await fetchImageBuffer(pin.thumbUrl, fetchImpl);
        }
      }
      if (!buf) continue;
      // Normalize/validate image buffer with sharp so broken images are skipped early
      try {
        await sharp(buf).metadata();
      } catch {
        continue;
      }
      const num = String(idx + 1).padStart(2, "0");
      const filename = `${num}-${toSafeSlug(pin.id).slice(0, 24)}.jpg`;
      results[idx] = { pin, index: idx + 1, buffer: buf, filename };
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, selected.length) }, () => worker()));

  const downloaded = results.filter((r): r is DownloadedPinImage => r !== null);
  if (downloaded.length === 0) {
    throw new Error("Failed to download any valid pin images to build the moodboard contact sheet.");
  }

  if (options.pinsDir) {
    mkdirSync(options.pinsDir, { recursive: true });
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
  const cellSize = options.cellSize ?? 360;
  const gap = options.gap ?? 16;

  const width = cols * cellSize + (cols + 1) * gap;
  const height = rows * cellSize + (rows + 1) * gap;

  const composites: sharp.OverlayOptions[] = [];
  for (let i = 0; i < downloaded.length; i++) {
    const item = downloaded[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const left = gap + col * (cellSize + gap);
    const top = gap + row * (cellSize + gap);

    const tile = await sharp(item.buffer)
      .rotate()
      .resize(cellSize, cellSize, { fit: "cover", position: "centre" })
      .toBuffer();

    const label = String(i + 1).padStart(2, "0");
    const badge = makeIndexBadgeSvg(label);

    composites.push({ input: tile, left, top });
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
