import sharp from "sharp";
import type {
  NormalizedCollection,
  OklchColor,
  PaletteSwatch,
  VisualDigest,
  VisualSignals,
} from "../types.js";
import type { DownloadedPinImage } from "./contact-sheet.js";
import { aggregateMaterials, measurePinMaterials, type PinMaterialMetrics } from "./materials.js";
import { extractPalette, type PaletteExtraction } from "./palette.js";
import { buildFormProfile } from "./profile.js";
import { synthesizeDesignSystem } from "./synthesizer.js";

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

interface PinGrayMetrics {
  contrastSpread: number;
  shadowRatio: number;
  highlightRatio: number;
  edgeDensity: number;
  negativeSpaceRatio: number;
  gridLinearity: number;
  textureEnergy: number;
}

async function measureGrayscaleSignals(buffer: Buffer): Promise<PinGrayMetrics | null> {
  try {
    const size = 64;
    const { data, info } = await sharp(buffer)
      .grayscale()
      .resize(size, size, { fit: "fill" })
      .raw()
      .toBuffer({ resolveWithObject: true });

    const w = info.width;
    const h = info.height;
    const total = w * h;
    if (total === 0) return null;

    const hist = new Uint32Array(256);
    let shadows = 0;
    let highlights = 0;

    for (let i = 0; i < total; i++) {
      const v = data[i];
      hist[v]++;
      if (v < 56) shadows++;
      if (v > 204) highlights++;
    }

    const percentile = (p: number): number => {
      const target = total * p;
      let acc = 0;
      for (let i = 0; i < 256; i++) {
        acc += hist[i];
        if (acc >= target) return i / 255;
      }
      return 1;
    };
    const contrastSpread = Math.max(0, percentile(0.9) - percentile(0.1));

    let gradSum = 0;
    let calmPixels = 0;
    let strongEdges = 0;
    let axisEdges = 0;
    let calmTextureSum = 0;
    const interior = Math.max(1, (w - 2) * (h - 2));

    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        const tl = data[(y - 1) * w + (x - 1)];
        const tc = data[(y - 1) * w + x];
        const tr = data[(y - 1) * w + (x + 1)];
        const ml = data[y * w + (x - 1)];
        const mr = data[y * w + (x + 1)];
        const bl = data[(y + 1) * w + (x - 1)];
        const bc = data[(y + 1) * w + x];
        const br = data[(y + 1) * w + (x + 1)];

        const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        const mag = Math.hypot(gx, gy) / 1020; // normalized ~0..1

        gradSum += mag;
        if (mag < 0.06) {
          calmPixels++;
          const meanN = (tc + bc + ml + mr) * 0.25;
          calmTextureSum += Math.abs(data[idx] - meanN) / 255;
        }
        if (mag >= 0.14) {
          strongEdges++;
          const ax = Math.abs(gx);
          const ay = Math.abs(gy);
          const ratio = Math.min(ax, ay) / (Math.max(ax, ay) + 1e-6);
          if (ratio < 0.28) axisEdges++; // within ~15 deg of horizontal/vertical
        }
      }
    }

    return {
      contrastSpread,
      shadowRatio: shadows / total,
      highlightRatio: highlights / total,
      edgeDensity: Math.min(1, (gradSum / interior) * 2.5),
      negativeSpaceRatio: calmPixels / interior,
      gridLinearity: strongEdges > 12 ? axisEdges / strongEdges : 0.5,
      textureEnergy: calmPixels > 0 ? Math.min(1, (calmTextureSum / calmPixels) * 14) : 0,
    };
  } catch {
    return null;
  }
}

function aggregateVisualSignals(perPin: PinGrayMetrics[]): VisualSignals {
  if (perPin.length === 0) {
    return {
      contrastSpread: 0.45,
      shadowRatio: 0.2,
      highlightRatio: 0.25,
      edgeDensity: 0.25,
      negativeSpaceRatio: 0.55,
      gridLinearity: 0.55,
      textureEnergy: 0.2,
      densityClass: "balanced",
      geometryClass: "balanced",
    };
  }

  const avg = (fn: (m: PinGrayMetrics) => number) =>
    Number((perPin.reduce((s, m) => s + fn(m), 0) / perPin.length).toFixed(3));

  const contrastSpread = avg((m) => m.contrastSpread);
  const shadowRatio = avg((m) => m.shadowRatio);
  const highlightRatio = avg((m) => m.highlightRatio);
  const edgeDensity = avg((m) => m.edgeDensity);
  const negativeSpaceRatio = avg((m) => m.negativeSpaceRatio);
  const gridLinearity = avg((m) => m.gridLinearity);
  const textureEnergy = avg((m) => m.textureEnergy);

  const densityClass: VisualSignals["densityClass"] =
    negativeSpaceRatio >= 0.62 && edgeDensity <= 0.24
      ? "minimal"
      : negativeSpaceRatio <= 0.38 || edgeDensity >= 0.42
        ? "dense"
        : "balanced";

  const geometryClass: VisualSignals["geometryClass"] =
    gridLinearity >= 0.56
      ? "architectural"
      : gridLinearity <= 0.41
        ? "organic"
        : "balanced";

  return {
    contrastSpread,
    shadowRatio,
    highlightRatio,
    edgeDensity,
    negativeSpaceRatio,
    gridLinearity,
    textureEnergy,
    densityClass,
    geometryClass,
  };
}

export async function analyzeCollectionVisuals(
  collection: NormalizedCollection,
  downloaded: DownloadedPinImage[],
): Promise<VisualDigest> {
  const samples: ColorSample[] = [];
  const grayMetrics: PinGrayMetrics[] = [];
  const materialMetrics: PinMaterialMetrics[] = [];
  const pinLuminance: number[] = [];
  let portrait = 0;
  let square = 0;
  let landscape = 0;

  for (const item of downloaded) {
    try {
      const meta = await sharp(item.buffer).metadata();
      if (meta.width && meta.height) {
        const rotated = Boolean(meta.orientation && meta.orientation >= 5 && meta.orientation <= 8);
        const effW = rotated ? meta.height : meta.width;
        const effH = rotated ? meta.width : meta.height;
        const ratio = effW / effH;
        if (ratio < 0.9) portrait++;
        else if (ratio > 1.1) landscape++;
        else square++;
      }

      const rotatedPipe = sharp(item.buffer).rotate();
      const [{ data }, gray] = await Promise.all([
        rotatedPipe
          .clone()
          .toColorspace("srgb")
          .removeAlpha()
          .resize(24, 24, { fit: "inside" })
          .raw()
          .toBuffer({ resolveWithObject: true }),
        measureGrayscaleSignals(await rotatedPipe.clone().toBuffer()),
      ]);

      if (gray) grayMetrics.push(gray);
      const material = await measurePinMaterials(item.buffer);
      if (material) materialMetrics.push(material);

      let pinLumSum = 0;
      let pinCount = 0;
      for (let i = 0; i + 2 < data.length; i += 3) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const oklch = rgbToOklch(r, g, b);
        samples.push({ r, g, b, ...oklch });
        pinLumSum += oklch.l;
        pinCount++;
      }
      if (pinCount > 0) pinLuminance.push(Number((pinLumSum / pinCount).toFixed(3)));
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

  let extraction: PaletteExtraction | null = null;
  try {
    extraction = await extractPalette(downloaded.map((d) => d.buffer));
  } catch {
    extraction = null;
  }
  let measuredPalette: PaletteSwatch[] | null = null;
  if (extraction && extraction.palette.length > 0) {
    // Swatch strips and consumers expect shares that sum to 100.
    const normalized = normalizeShares(extraction.palette.map((sw) => Math.max(0.001, sw.share)));
    measuredPalette = extraction.palette.map((sw, i) => ({ ...sw, share: normalized[i] }));
  }
  const palette = measuredPalette ?? assignSwatchRoles(rawSwatches);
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

  const signals = aggregateVisualSignals(grayMetrics);
  const materials = materialMetrics.length > 0 ? aggregateMaterials(materialMetrics) : null;
  const form = buildFormProfile({
    signals,
    materials,
    palette: extraction,
    pinLuminance,
    polarity,
    avgLuminance,
    name: collection.name,
    pinTitles: collection.pins.map((p) => p.title ?? ""),
  });
  const accents = (extraction?.accents ?? []).map((a) => ({
    hex: a.hex,
    oklch: { l: Number(a.oklch.l.toFixed(3)), c: Number(a.oklch.c.toFixed(3)), h: Number(a.oklch.h.toFixed(1)) },
    pinCoverage: Number(a.pinCoverage.toFixed(3)),
    share: Number(a.share.toFixed(4)),
    hueFamily: a.hueFamily,
  }));
  const gradients = (extraction?.gradients ?? []).map((g) => ({
    stops: g.stops.map((stop) => stop.hex),
    kind: g.kind,
    recurrence: g.recurrence,
  }));
  const baseDigest = {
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
    signals,
    form,
    accents,
    gradients,
    harmony: extraction?.harmony,
    hueDiversity: extraction ? Number(extraction.hueDiversity.toFixed(3)) : undefined,
    topDomains,
    pins: downloaded.map((d, i) => ({
      ...d.pin,
      title: d.pin.title || `Pin ${String(i + 1).padStart(2, "0")}`,
    })),
    childBoards: collection.childBoards,
  };

  return {
    ...baseDigest,
    designSystem: synthesizeDesignSystem(baseDigest, signals),
  };
}
