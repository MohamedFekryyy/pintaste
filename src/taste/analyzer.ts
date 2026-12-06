import sharp from "sharp";
import type {
  NormalizedCollection,
  OklchColor,
  PaletteSwatch,
  VisualDigest,
} from "../types.js";
import type { DownloadedPinImage } from "./contact-sheet.js";

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

export function rgbToOklch(r: number, g: number, b: number): OklchColor {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);

  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;

  const C = Math.hypot(A, B);
  let H = (Math.atan2(B, A) * 180) / Math.PI;
  if (H < 0) H += 360;

  return {
    l: Number(L.toFixed(3)),
    c: Number(C.toFixed(3)),
    h: Number((C < 0.004 ? 0 : H).toFixed(1)),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("")
  );
}

interface ColorSample {
  r: number;
  g: number;
  b: number;
  l: number;
  c: number;
  h: number;
}

interface Bucket {
  count: number;
  sumR: number;
  sumG: number;
  sumB: number;
}

function assignSwatchRoles(
  raw: Array<{ hex: string; oklch: OklchColor; share: number }>,
): PaletteSwatch[] {
  if (raw.length === 0) return [];
  const byShare = [...raw].sort((a, b) => b.share - a.share);
  const groundHex = byShare[0].hex;

  const sortedByContrast = [...raw]
    .filter((c) => c.hex !== groundHex)
    .sort((a, b) => Math.abs(b.oklch.l - byShare[0].oklch.l) - Math.abs(a.oklch.l - byShare[0].oklch.l));
  const inkHex = sortedByContrast[0]?.hex;

  const byChroma = [...raw]
    .filter((c) => c.hex !== groundHex && c.hex !== inkHex)
    .sort((a, b) => b.oklch.c - a.oklch.c);
  const accentHex = byChroma[0] && byChroma[0].oklch.c >= 0.06 ? byChroma[0].hex : undefined;

  let assignedSurface = false;
  return byShare.map((item) => {
    let roleHint: PaletteSwatch["roleHint"] = "muted";
    if (item.hex === groundHex) {
      roleHint = "ground";
    } else if (item.hex === inkHex) {
      roleHint = "ink";
    } else if (item.hex === accentHex) {
      roleHint = "accent";
    } else if (!assignedSurface && Math.abs(item.oklch.l - byShare[0].oklch.l) <= 0.18) {
      roleHint = "surface";
      assignedSurface = true;
    }
    return { ...item, roleHint };
  });
}

function normalizeShares(counts: number[]): number[] {
  const total = counts.reduce((acc, n) => acc + n, 0) || 1;
  const raw = counts.map((c) => (c / total) * 100);
  const rounded = raw.map((v) => Math.max(1, Math.round(v)));
  const diff = 100 - rounded.reduce((a, b) => a + b, 0);
  if (rounded.length > 0 && diff !== 0) {
    rounded[0] = Math.max(1, rounded[0] + diff);
  }
  return rounded;
}

export async function analyzeCollectionVisuals(
  collection: NormalizedCollection,
  downloaded: DownloadedPinImage[],
): Promise<VisualDigest> {
  const samples: ColorSample[] = [];
  let portrait = 0;
  let square = 0;
  let landscape = 0;

  for (const item of downloaded) {
    try {
      const meta = await sharp(item.buffer).metadata();
      if (meta.width && meta.height) {
        const ratio = meta.width / meta.height;
        if (ratio < 0.9) portrait++;
        else if (ratio > 1.1) landscape++;
        else square++;
      }

      const { data } = await sharp(item.buffer)
        .removeAlpha()
        .resize(24, 24, { fit: "inside" })
        .raw()
        .toBuffer({ resolveWithObject: true });

      for (let i = 0; i + 2 < data.length; i += 3) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const oklch = rgbToOklch(r, g, b);
        samples.push({ r, g, b, ...oklch });
      }
    } catch {
      // ignore corrupted sample
    }
  }

  // Quantize RGB into coarse 5-bit-per-channel buckets then merge nearest perceptual clusters
  const buckets = new Map<string, Bucket>();
  let lumSum = 0;
  let chromaSum = 0;
  let warmWeight = 0;
  let coolWeight = 0;

  for (const s of samples) {
    lumSum += s.l;
    chromaSum += s.c;
    if (s.c >= 0.03) {
      if ((s.h >= 0 && s.h <= 100) || s.h >= 320) warmWeight += s.c;
      else if (s.h >= 150 && s.h <= 290) coolWeight += s.c;
    }
    const key = `${s.r >> 5}-${s.g >> 5}-${s.b >> 5}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.count++;
      existing.sumR += s.r;
      existing.sumG += s.g;
      existing.sumB += s.b;
    } else {
      buckets.set(key, { count: 1, sumR: s.r, sumG: s.g, sumB: s.b });
    }
  }

  const rankedBuckets = [...buckets.values()].sort((a, b) => b.count - a.count);
  const merged: Array<{ r: number; g: number; b: number; count: number; oklch: OklchColor }> = [];

  for (const b of rankedBuckets) {
    const r = b.sumR / b.count;
    const g = b.sumG / b.count;
    const bl = b.sumB / b.count;
    const oklch = rgbToOklch(r, g, bl);

    const similar = merged.find((m) => {
      const dl = m.oklch.l - oklch.l;
      const dc = m.oklch.c - oklch.c;
      const dh =
        m.oklch.c > 0.02 && oklch.c > 0.02
          ? Math.min(Math.abs(m.oklch.h - oklch.h), 360 - Math.abs(m.oklch.h - oklch.h)) / 180
          : 0;
      return Math.hypot(dl, dc * 2, dh * 0.4) < 0.16;
    });

    if (similar) {
      const total = similar.count + b.count;
      similar.r = (similar.r * similar.count + r * b.count) / total;
      similar.g = (similar.g * similar.count + g * b.count) / total;
      similar.b = (similar.b * similar.count + bl * b.count) / total;
      similar.count = total;
      similar.oklch = rgbToOklch(similar.r, similar.g, similar.b);
    } else {
      merged.push({ r, g, b: bl, count: b.count, oklch });
    }

    if (merged.length >= 16) break;
  }

  const topClusters = merged.sort((a, b) => b.count - a.count).slice(0, 6);
  const shares = normalizeShares(topClusters.map((c) => c.count));
  const rawSwatches = topClusters.map((c, idx) => ({
    hex: rgbToHex(c.r, c.g, c.b),
    oklch: c.oklch,
    share: shares[idx],
  }));

  const palette = assignSwatchRoles(rawSwatches);
  const sampleCount = samples.length || 1;
  const avgLuminance = Number((lumSum / sampleCount).toFixed(3));
  const avgChroma = Number((chromaSum / sampleCount).toFixed(3));

  const polarity: VisualDigest["polarity"] =
    avgLuminance >= 0.6 ? "light" : avgLuminance <= 0.42 ? "dark" : "mixed";

  const warmth: VisualDigest["warmth"] =
    warmWeight > coolWeight * 1.25
      ? "warm"
      : coolWeight > warmWeight * 1.25
        ? "cool"
        : "neutral";

  const domainCounts = new Map<string, number>();
  for (const pin of collection.pins) {
    if (!pin.domain) continue;
    domainCounts.set(pin.domain, (domainCounts.get(pin.domain) ?? 0) + 1);
  }
  const topDomains = [...domainCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([domain, count]) => ({ domain, count }));

  return {
    slug: collection.slug,
    name: collection.name,
    sourceUrl: collection.sourceUrl,
    kind: collection.kind,
    pinCount: collection.pinCount,
    sampledCount: downloaded.length,
    fetchedAt: collection.fetchedAt,
    polarity,
    avgLuminance,
    avgChroma,
    warmth,
    aspectProfile: { portrait, square, landscape },
    palette,
    topDomains,
    pins: downloaded.map((d, i) => ({
      ...d.pin,
      title: d.pin.title || `Pin ${String(i + 1).padStart(2, "0")}`,
    })),
    childBoards: collection.childBoards,
  };
}
