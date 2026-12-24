/**
 * Material & form signals for moodboard pins.
 *
 * The grayscale analyzer in analyzer.ts measures contrast, edge density and
 * axis alignment. It cannot tell a glossy 3D app icon from a flat editorial
 * card. This module adds classical, dependency-free computer-vision measures
 * computed on raw pixel buffers (via `sharp`) that describe *material*
 * (gloss, gradients, iridescence, glass, grain, depth) and *form* (dominant
 * shape, corner radius, composition, symmetry), plus votes for the
 * medium (photo / 3D render / illustration / UI / typography) and the finish.
 *
 * Every number is derived from a measurement on the image; thresholds were
 * calibrated on real boards (glossy icon sets, interior photography, grainy
 * editorial collages) and synthetic counter-examples.
 */
import sharp from "sharp";

export type ShapeClass = "sharp" | "rounded" | "squircle" | "pill/circle" | "organic";
export type MediumClass = "photo" | "3d-render" | "illustration" | "ui" | "typography" | "mixed";
export type FinishClass = "matte" | "glossy" | "glass" | "metallic" | "paper" | "grainy";

type ConcreteMedium = Exclude<MediumClass, "mixed">;

export interface ShapeMetrics {
  /** Estimated corner radius divided by the shorter side of the shape (0 sharp .. 0.5 circle/pill). */
  cornerRadiusRatio: number;
  /** Equivalent superellipse exponent |x|^n + |y|^n = 1 with the same diagonal corner cut (2 = circle, ~4-5 = squircle, large = sharp). */
  superellipseN: number;
  /** |measured fill - rounded-rect model fill| + concavity penalty; high = shape is not a rounded rectangle. */
  fitError: number;
  shapeClass: ShapeClass;
  /** Number of comparable shapes measured in the pin (e.g. an icon grid). */
  shapeCount: number;
}

export interface PinMaterialMetrics {
  /** Analysis raster size after resize. */
  width: number;
  height: number;
  /** Share of border pixels that follow a smooth background model (1 = studio/flat ground, 0 = edge-to-edge photo). */
  backgroundUniformity: number;
  /** Mean OKLab lightness of the background model (border). */
  groundLightness: number;
  /** True when a subject stands on a uniform ground with margins. */
  isolatedSubject: boolean;
  /** Fraction of the frame covered by the foreground subject(s) (1 when not isolated). */
  subjectCoverage: number;

  /** Soft specular highlights: small bright near-white blobs with soft falloff inside darker/colored surroundings. */
  glossiness: number;
  /** Share of content pixels inside qualifying specular blobs. */
  specularShare: number;
  /** Share of 8x8 content blocks that fit a tilted RGB plane: real change across the block, tiny residual. */
  gradientShare: number;
  /** Share of content pixels that are flat fills. */
  flatShare: number;
  /** Share of content pixels with noisy/structured micro-texture (high 2nd derivative relative to 1st). */
  textureShare: number;
  /** Hue sweeps along smooth chromatic gradients spanning several hue families. */
  iridescence: number;
  /** Bright rim light along the subject outline with a soft interior (frosted glass / glassmorphism). */
  glassiness: number;
  /** Share of subject outline that carries a bright inner rim. */
  rimLight: number;
  /** 1 - crispness of strong edges (defocus, motion blur, soft renders). */
  softFocus: number;
  /** Mean normalised step sharpness of strong edges (1 = one-pixel step). */
  edgeSharpness: number;
  /** Elevation from cast halo (shadow/glow with falloff) and internal form shading. */
  depth: number;
  /** Dark halo with falloff around the subject (drop shadow). */
  shadow: number;
  /** Bright halo with falloff around the subject (glow / bloom). */
  glow: number;
  /** Share of subject interior pixels with smooth (low 2nd-derivative) tonal change: form shading. */
  shading: number;
  /** Dominant shape analysis; null when no isolated subject was found. */
  shape: ShapeMetrics | null;
  /** 0..1 roundness derived from the corner radius ratio (0.5 ratio = 1). */
  roundness: number;
  /** Film grain / paper tooth: robust noise sigma in calm regions, normalised. */
  grainNoise: number;
  /** Raw grain sigma (0..1 luminance units at 384px). */
  grainSigma: number;
  /** Thin-stroke ink on a uniform ground. */
  lineArt: number;
  /** OKLCH chroma >= 0.15 share. */
  vividShare: number;
  /** OKLCH chroma < 0.03 share. */
  neutralShare: number;
  meanChroma: number;
  /** Number of 30° hue families holding >= 6% of chromatic pixels. */
  hueCount: number;
  /** Coverage of the 8 most frequent 12-bit colors (Athitsos "prevalent color"). */
  prevalentColorCoverage: number;
  /** log-scaled count of distinct 12-bit colors. */
  colorRichness: number;
  /** Share of strong edges within 15° of horizontal/vertical. */
  axisAlignment: number;
  /** Glyph-like components that sit in text rows, counted at 800px. */
  textGlyphs: number;
  /** Share of an 8x8 grid holding the center of a text row: interfaces scatter labels, posters group them. */
  textSpread: number;
  /** Share of text rows shorter than 9 times their height: labels and values rather than running text. */
  shortRowShare: number;
  /** Subject centered in frame with margins. */
  centeredSubject: number;
  /** Best mirror symmetry (vertical or horizontal axis). */
  symmetry: number;
  /** Probability of each medium; the five add up to 1. */
  mediumScores: Record<ConcreteMedium, number>;
  mediumClass: ConcreteMedium;
  finishClass: FinishClass;
}

export interface MaterialSignals {
  sampleCount: number;
  glossiness: number;
  specularShare: number;
  gradientShare: number;
  flatShare: number;
  textureShare: number;
  iridescence: number;
  glassiness: number;
  softFocus: number;
  depth: number;
  shadow: number;
  glow: number;
  /** 0..1, from the median corner radius ratio of measured shapes. */
  roundness: number;
  /** Median corner radius / shorter side of measured shapes (null when no shapes measured). */
  cornerRadiusRatio: number | null;
  /** Median equivalent superellipse exponent (null when no shapes measured). */
  superellipseN: number | null;
  /** "none" unless shapes were measured on >= 30% of pins (isolated subjects). */
  shapeClass: ShapeClass | "none";
  /** Per-pin shape classes for every pin where a shape was measured. */
  shapeVotes: Partial<Record<ShapeClass, number>>;
  grainNoise: number;
  lineArt: number;
  vividShare: number;
  neutralShare: number;
  meanChroma: number;
  hueCount: number;
  groundLightness: number;
  isolatedSubjectShare: number;
  centeredSubject: number;
  symmetry: number;
  mediumClass: MediumClass;
  mediumVotes: Partial<Record<ConcreteMedium, number>>;
  finishClass: FinishClass;
  finishVotes: Partial<Record<FinishClass, number>>;
}

const SIZE = 192;
const GRAIN_SIZE = 384;
/** Interface labels are only a few pixels tall on a pin, so text rows need a much larger raster than SIZE. */
const TEXT_SIZE = 800;

// ---------------------------------------------------------------------------
// small numeric helpers

const clamp01 = (v: number): number => (Number.isFinite(v) ? (v < 0 ? 0 : v > 1 ? 1 : v) : 0);
const round3 = (v: number): number => Number((Number.isFinite(v) ? v : 0).toFixed(3));

const SRGB_LINEAR = (() => {
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    lut[i] = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }
  return lut;
})();

/** Separable box blur with clamped borders. */
function boxBlur(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  if (radius <= 0) return src.slice();
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const win = radius * 2 + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let k = -radius; k <= radius; k++) acc += src[row + Math.min(w - 1, Math.max(0, k))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / win;
      const add = Math.min(w - 1, x + radius + 1);
      const sub = Math.max(0, x - radius);
      acc += src[row + add] - src[row + sub];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let k = -radius; k <= radius; k++) acc += tmp[Math.min(h - 1, Math.max(0, k)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / win;
      const add = Math.min(h - 1, y + radius + 1);
      const sub = Math.max(0, y - radius);
      acc += tmp[add * w + x] - tmp[sub * w + x];
    }
  }
  return out;
}

/** 1-D box smoothing of a line (clamped). */
function smoothLine(line: Float32Array, radius: number): Float32Array {
  const n = line.length;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    let c = 0;
    for (let k = i - radius; k <= i + radius; k++) {
      if (k < 0 || k >= n) continue;
      s += line[k];
      c++;
    }
    out[i] = s / Math.max(1, c);
  }
  return out;
}

interface Component {
  label: number;
  area: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  sumX: number;
  sumY: number;
  touchesBorder: number; // bitmask: 1 top, 2 right, 4 bottom, 8 left
}

/** 8-connected component labelling of a binary mask. */
function labelComponents(mask: Uint8Array, w: number, h: number): { labels: Int32Array; comps: Component[] } {
  const labels = new Int32Array(w * h).fill(-1);
  const comps: Component[] = [];
  const stack = new Int32Array(w * h);
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || labels[start] !== -1) continue;
    const label = comps.length;
    const comp: Component = { label, area: 0, x0: w, y0: h, x1: -1, y1: -1, sumX: 0, sumY: 0, touchesBorder: 0 };
    let sp = 0;
    stack[sp++] = start;
    labels[start] = label;
    while (sp > 0) {
      const p = stack[--sp];
      const x = p % w;
      const y = (p - x) / w;
      comp.area++;
      comp.sumX += x;
      comp.sumY += y;
      if (x < comp.x0) comp.x0 = x;
      if (x > comp.x1) comp.x1 = x;
      if (y < comp.y0) comp.y0 = y;
      if (y > comp.y1) comp.y1 = y;
      if (y === 0) comp.touchesBorder |= 1;
      if (x === w - 1) comp.touchesBorder |= 2;
      if (y === h - 1) comp.touchesBorder |= 4;
      if (x === 0) comp.touchesBorder |= 8;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if ((dx === 0 && dy === 0) || nx < 0 || nx >= w) continue;
          const q = ny * w + nx;
          if (mask[q] && labels[q] === -1) {
            labels[q] = label;
            stack[sp++] = q;
          }
        }
      }
    }
    comps.push(comp);
  }
  return { labels, comps };
}

/**
 * Multi-source BFS (chessboard metric). Seeds get distance 0; returns -1 for
 * pixels not reached within `limit` or not allowed.
 */
function bfsDistance(
  seeds: Uint8Array,
  w: number,
  h: number,
  limit: number,
  allowed?: Uint8Array,
): Int16Array {
  const dist = new Int16Array(w * h).fill(-1);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < w * h; i++) {
    if (seeds[i]) {
      dist[i] = 0;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const p = queue[head++];
    const d = dist[p];
    if (d >= limit) continue;
    const x = p % w;
    const y = (p - x) / w;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= h) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        if ((dx === 0 && dy === 0) || nx < 0 || nx >= w) continue;
        const q = ny * w + nx;
        if (dist[q] !== -1) continue;
        if (allowed && !allowed[q]) continue;
        dist[q] = d + 1;
        queue[tail++] = q;
      }
    }
  }
  return dist;
}

/** Distance of each mask pixel to the nearest non-mask pixel (image outside counts as non-mask). */
function innerDistance(mask: Uint8Array, w: number, h: number, limit: number): Int16Array {
  const seeds = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (!mask[i]) seeds[i] = 1;
  const dist = bfsDistance(seeds, w, h, limit, mask);
  // pixels on the image border that are inside the mask are 1 away from "outside"
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x !== 0 && y !== 0 && x !== w - 1 && y !== h - 1) continue;
      const i = y * w + x;
      if (mask[i] && (dist[i] === -1 || dist[i] > 1)) dist[i] = 1;
    }
  }
  for (let i = 0; i < w * h; i++) if (mask[i] && dist[i] === -1) dist[i] = limit + 1;
  return dist;
}

function fillHoles(mask: Uint8Array, w: number, h: number): Uint8Array {
  const outside = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let sp = 0;
  const push = (i: number) => {
    if (!mask[i] && !outside[i]) {
      outside[i] = 1;
      stack[sp++] = i;
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (sp > 0) {
    const p = stack[--sp];
    const x = p % w;
    const y = (p - x) / w;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (y > 0) push(p - w);
    if (y < h - 1) push(p + w);
  }
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = outside[i] ? 0 : 1;
  return out;
}

// ---------------------------------------------------------------------------
// pixel planes

interface Planes {
  w: number;
  h: number;
  n: number;
  r: Float32Array; // sRGB 0..1
  g: Float32Array;
  b: Float32Array;
  L: Float32Array; // OKLab lightness 0..1
  C: Float32Array; // OKLab chroma
  H: Float32Array; // OKLab hue degrees (meaningful when C > ~0.03)
  S: Float32Array; // HSV saturation
  V: Float32Array; // HSV value
}

function buildPlanes(data: Buffer, w: number, h: number, channels: number): Planes {
  const n = w * h;
  const r = new Float32Array(n);
  const g = new Float32Array(n);
  const b = new Float32Array(n);
  const L = new Float32Array(n);
  const C = new Float32Array(n);
  const H = new Float32Array(n);
  const S = new Float32Array(n);
  const V = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const R = data[i * channels];
    const G = data[i * channels + 1];
    const B = data[i * channels + 2];
    r[i] = R / 255;
    g[i] = G / 255;
    b[i] = B / 255;
    const max = Math.max(R, G, B);
    const min = Math.min(R, G, B);
    V[i] = max / 255;
    S[i] = max === 0 ? 0 : (max - min) / max;
    const lr = SRGB_LINEAR[R];
    const lg = SRGB_LINEAR[G];
    const lb = SRGB_LINEAR[B];
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
    const LL = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const BB = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    L[i] = LL;
    C[i] = Math.hypot(A, BB);
    let hue = (Math.atan2(BB, A) * 180) / Math.PI;
    if (hue < 0) hue += 360;
    H[i] = hue;
  }
  return { w, h, n, r, g, b, L, C, H, S, V };
}

function hueDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

// ---------------------------------------------------------------------------
// background model (Coons patch from smoothed border lines)

interface Background {
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
  uniformity: number;
  lightness: number;
  /** Robust spread (0..255 RGB distance) of border pixels around the model. */
  residual: number;
}

function modelBackground(p: Planes): Background {
  const { w, h } = p;
  const inset = Math.min(1, Math.min(w, h) - 1);
  const rad = Math.max(3, Math.round(Math.min(w, h) * 0.06));
  const line = (plane: Float32Array, horizontal: boolean, index: number): Float32Array => {
    const len = horizontal ? w : h;
    const out = new Float32Array(len);
    for (let k = 0; k < len; k++) out[k] = horizontal ? plane[index * w + k] : plane[k * w + index];
    return smoothLine(out, rad);
  };
  const planes = [p.r, p.g, p.b];
  const models: Float32Array[] = [];
  for (const plane of planes) {
    const top = line(plane, true, inset);
    const bottom = line(plane, true, h - 1 - inset);
    const left = line(plane, false, inset);
    const right = line(plane, false, w - 1 - inset);
    const c00 = (top[0] + left[0]) / 2;
    const c10 = (top[w - 1] + right[0]) / 2;
    const c01 = (bottom[0] + left[h - 1]) / 2;
    const c11 = (bottom[w - 1] + right[h - 1]) / 2;
    const model = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const v = h > 1 ? y / (h - 1) : 0;
      for (let x = 0; x < w; x++) {
        const u = w > 1 ? x / (w - 1) : 0;
        const lin =
          (1 - v) * top[x] + v * bottom[x] + (1 - u) * left[y] + u * right[y] -
          ((1 - u) * (1 - v) * c00 + u * (1 - v) * c10 + (1 - u) * v * c01 + u * v * c11);
        model[y * w + x] = lin;
      }
    }
    models.push(model);
  }
  // border conformity: share of the outer 2px ring within 18/255 RGB distance of the model
  const devs: number[] = [];
  let within = 0;
  let lightSum = 0;
  let count = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x > 1 && y > 1 && x < w - 2 && y < h - 2) continue;
      const i = y * w + x;
      const d =
        Math.hypot(p.r[i] - models[0][i], p.g[i] - models[1][i], p.b[i] - models[2][i]) * 255;
      devs.push(d);
      if (d < 18) within++;
      lightSum += p.L[i];
      count++;
    }
  }
  devs.sort((a, b) => a - b);
  const median = devs[Math.floor(devs.length / 2)] ?? 0;
  // also penalise borders that are smooth but wildly varying (a photo with a sky band)
  return {
    r: models[0],
    g: models[1],
    b: models[2],
    uniformity: count ? within / count : 0,
    lightness: count ? lightSum / count : 0.5,
    residual: median,
  };
}

// ---------------------------------------------------------------------------
// shape analysis

function analyzeShape(
  mask: Uint8Array,
  w: number,
  comp: Component,
): { ratio: number; fitError: number; n: number; concavity: number } | null {
  const bw = comp.x1 - comp.x0 + 1;
  const bh = comp.y1 - comp.y0 + 1;
  const minSide = Math.min(bw, bh);
  if (minSide < 20) return null;
  const at = (x: number, y: number) => mask[y * w + x] === 1;
  const maxT = Math.floor(minSide / 2);
  const walk = (sx: number, sy: number, dx: number, dy: number): number => {
    for (let t = 0; t <= maxT; t++) {
      if (at(sx + dx * t, sy + dy * t)) return t;
    }
    return maxT;
  };
  const gaps = [
    walk(comp.x0, comp.y0, 1, 1),
    walk(comp.x1, comp.y0, -1, 1),
    walk(comp.x0, comp.y1, 1, -1),
    walk(comp.x1, comp.y1, -1, -1),
  ].sort((a, b) => a - b);
  // robust: mean of the middle two corners (one corner may carry a shadow, badge or glyph)
  const t = (gaps[1] + gaps[2]) / 2;
  // a circle of radius r tangent to both sides meets the diagonal at r(1 - 1/sqrt2)
  const radius = t / (1 - Math.SQRT1_2);
  const ratio = Math.min(0.5, radius / minSide);
  const spread = (gaps[3] - gaps[0]) / Math.max(2, t + 1);

  // fill check against the rounded-rectangle model area w*h - (4 - pi) r^2
  let area = 0;
  let concaveRows = 0;
  for (let y = comp.y0; y <= comp.y1; y++) {
    let runs = 0;
    let prev = false;
    for (let x = comp.x0; x <= comp.x1; x++) {
      const v = at(x, y);
      if (v) area++;
      if (v && !prev) runs++;
      prev = v;
    }
    if (runs > 1) concaveRows++;
  }
  const r = ratio * minSide;
  const predicted = (bw * bh - (4 - Math.PI) * r * r) / (bw * bh);
  const actual = area / (bw * bh);
  const concavity = concaveRows / bh;
  const fitError = Math.abs(actual - predicted) + concavity * 0.5 + Math.max(0, spread - 1.2) * 0.05;
  // equivalent superellipse exponent with the same diagonal cut: gap/a = 1 - 2^(-1/n)
  const g = Math.min(0.999, t / (minSide / 2));
  const n = g <= 0.001 ? 40 : Math.min(40, Math.max(1, -1 / Math.log2(1 - g)));
  return { ratio, fitError, n, concavity };
}

function classifyShape(ratio: number, fitError: number): ShapeClass {
  if (fitError > 0.075) return "organic";
  if (ratio < 0.05) return "sharp";
  if (ratio < 0.17) return "rounded";
  if (ratio < 0.36) return "squircle";
  return "pill/circle";
}

interface ShapeCandidate {
  results: Array<{ ratio: number; fitError: number; n: number; concavity: number; area: number }>;
  fitError: number;
  union: Uint8Array;
  area: number;
}

/** Morphological closing (chessboard radius r): bridges small gaps in rims and outlines. */
function closeMask(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const grown = bfsDistance(mask, w, h, r);
  const dil = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (grown[i] !== -1) dil[i] = 1;
  const inner = innerDistance(dil, w, h, r + 1);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (dil[i] && inner[i] > r) out[i] = 1;
  // keep original pixels (closing never removes foreground)
  for (let i = 0; i < w * h; i++) if (mask[i]) out[i] = 1;
  return out;
}

/** Bounding box / area of a binary mask restricted to a window. */
function maskComponent(mask: Uint8Array, w: number, x0: number, y0: number, x1: number, y1: number): Component {
  const comp: Component = { label: 0, area: 0, x0: x1, y0: y1, x1: x0, y1: y0, sumX: 0, sumY: 0, touchesBorder: 0 };
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!mask[y * w + x]) continue;
      comp.area++;
      comp.sumX += x;
      comp.sumY += y;
      if (x < comp.x0) comp.x0 = x;
      if (x > comp.x1) comp.x1 = x;
      if (y < comp.y0) comp.y0 = y;
      if (y > comp.y1) comp.y1 = y;
    }
  }
  return comp;
}

/**
 * Split a blob made of touching shapes: erode until it falls apart into
 * comparable seeds, then grow the seeds back inside the original blob
 * (multi-label BFS, a watershed-lite that preserves the original outline).
 */
function splitTouching(
  filled: Uint8Array,
  w: number,
  h: number,
  comp: Component,
): Array<{ mask: Uint8Array; comp: Component }> {
  const n = w * h;
  const minSide = Math.min(comp.x1 - comp.x0 + 1, comp.y1 - comp.y0 + 1);
  const inner = innerDistance(filled, w, h, 24);
  for (const k of [2, 3, 4, 6, 9, 13, 18, 24]) {
    if (k > minSide / 4) break;
    const seeds = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (filled[i] && inner[i] > k) seeds[i] = 1;
    const { labels, comps } = labelComponents(seeds, w, h);
    if (comps.length < 2) continue;
    const biggest = Math.max(...comps.map((c) => c.area));
    const keep = comps.filter((c) => c.area >= biggest * 0.25);
    if (keep.length < 2) continue;
    const owner = new Int32Array(n).fill(-1);
    const queue = new Int32Array(n);
    let head = 0;
    let tail = 0;
    keep.forEach((c, idx) => {
      for (let y = c.y0; y <= c.y1; y++) {
        for (let x = c.x0; x <= c.x1; x++) {
          const i = y * w + x;
          if (labels[i] === c.label) {
            owner[i] = idx;
            queue[tail++] = i;
          }
        }
      }
    });
    while (head < tail) {
      const p = queue[head++];
      const x = p % w;
      const y = (p - x) / w;
      const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1];
      for (const q of nb) {
        if (q < 0 || !filled[q] || owner[q] !== -1) continue;
        owner[q] = owner[p];
        queue[tail++] = q;
      }
    }
    return keep.map((_, idx) => {
      const mask = new Uint8Array(n);
      for (let i = 0; i < n; i++) if (owner[i] === idx) mask[i] = 1;
      return { mask, comp: maskComponent(mask, w, comp.x0, comp.y0, comp.x1, comp.y1) };
    });
  }
  return [];
}

function shapeCandidate(
  subject: Uint8Array,
  dist: Float32Array,
  threshold: number,
  w: number,
  h: number,
  globalClose: number,
): ShapeCandidate {
  const n = w * h;
  const raw = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (subject[i] && dist[i] > threshold) raw[i] = 1;
  // global closing is optional: off keeps neighbouring grid tiles apart, on bridges broken rims
  const { labels, comps } = labelComponents(globalClose > 0 ? closeMask(raw, w, h, globalClose) : raw, w, h);
  comps.sort((a, b) => b.area - a.area);
  const largest = comps[0];
  const union = new Uint8Array(n);
  const results: ShapeCandidate["results"] = [];
  let area = 0;
  if (!largest) return { results, fitError: 1, union, area };
  const picked = comps.filter((c) => c.area >= largest.area * 0.3 && c.area >= n * 0.008).slice(0, 8);
  for (const c of picked) {
    const m = new Uint8Array(n);
    for (let y = c.y0; y <= c.y1; y++) {
      for (let x = c.x0; x <= c.x1; x++) {
        const i = y * w + x;
        if (labels[i] === c.label) m[i] = 1;
      }
    }
    // per-shape closing bridges small breaks in glowing rims before hole filling
    const filled = fillHoles(closeMask(m, w, h, 2), w, h);
    let filledArea = 0;
    for (let i = 0; i < n; i++) {
      if (filled[i]) {
        union[i] = 1;
        filledArea++;
      }
    }
    area += filledArea;
    if (c.touchesBorder) continue;
    const res = analyzeShape(filled, w, c);
    if (!res) continue;
    if (res.fitError > 0.075 || res.concavity > 0.02) {
      // touching tiles (icon grids) merge into one notched blob: try to split them
      const parts = splitTouching(filled, w, h, c);
      if (parts.length >= 2) {
        const partRes = parts
          .map((part) => ({ part, r: analyzeShape(part.mask, w, part.comp) }))
          .filter((x): x is { part: { mask: Uint8Array; comp: Component }; r: NonNullable<ReturnType<typeof analyzeShape>> } => x.r !== null);
        const partArea = partRes.reduce((s, x) => s + x.part.comp.area, 0);
        const partFit = partArea ? partRes.reduce((s, x) => s + x.r.fitError * x.part.comp.area, 0) / partArea : 1;
        const better = res.fitError > 0.075 ? partFit < res.fitError - 0.02 : partFit <= 0.075;
        if (partRes.length >= 2 && better) {
          for (const x of partRes) results.push({ ...x.r, area: x.part.comp.area });
          continue;
        }
      }
    }
    results.push({ ...res, area: filledArea });
  }
  const total = results.reduce((s, r) => s + r.area, 0);
  const fitError = total ? results.reduce((s, r) => s + r.fitError * r.area, 0) / total : 1;
  return { results, fitError, union, area };
}

/**
 * Share of content blocks (8x8) that are well described by a tilted plane in
 * RGB: a real ramp (enough change across the block) with a tiny least-squares
 * residual. Rendered/vector gradients pass; photographic texture, noise, edges
 * and flat fills do not.
 */
function blockGradientShare(p: Planes, content: Uint8Array, w: number, h: number): number {
  const B = 8;
  const half = (B - 1) / 2;
  let sxx = 0;
  for (let k = 0; k < B; k++) sxx += (k - half) * (k - half);
  sxx *= B; // sum over the block of x^2 (same for y)
  let blocks = 0;
  let ramps = 0;
  for (let by = 0; by + B <= h; by += B) {
    for (let bx = 0; bx + B <= w; bx += B) {
      let inside = 0;
      for (let y = by; y < by + B; y++) for (let x = bx; x < bx + B; x++) inside += content[y * w + x];
      if (inside < B * B * 0.75) continue;
      blocks++;
      let change2 = 0;
      let res2 = 0;
      for (const ch of [p.r, p.g, p.b]) {
        let mean = 0;
        let sx = 0;
        let sy = 0;
        for (let y = 0; y < B; y++) {
          for (let x = 0; x < B; x++) {
            const v = ch[(by + y) * w + bx + x];
            mean += v;
            sx += (x - half) * v;
            sy += (y - half) * v;
          }
        }
        mean /= B * B;
        const a = sx / sxx;
        const b = sy / sxx;
        change2 += (a * a + b * b) * (B - 1) * (B - 1);
        for (let y = 0; y < B; y++) {
          for (let x = 0; x < B; x++) {
            const r = ch[(by + y) * w + bx + x] - (mean + a * (x - half) + b * (y - half));
            res2 += r * r;
          }
        }
      }
      const change = Math.sqrt(change2 / 3);
      const residual = Math.sqrt(res2 / (3 * B * B));
      // >= 3% change across the block, residual <= 12% of that change (or JPEG-level 0.004)
      if (change >= 0.03 && residual <= Math.max(0.004, 0.12 * change)) ramps++;
    }
  }
  return blocks ? ramps / blocks : 0;
}

// ---------------------------------------------------------------------------
// grain (higher resolution luminance)

function measureGrain(gray: Buffer, w: number, h: number): number {
  const n = w * h;
  const Y = new Float32Array(n);
  for (let i = 0; i < n; i++) Y[i] = gray[i] / 255;
  const fine = boxBlur(Y, w, h, 1);
  const coarse = boxBlur(Y, w, h, 3);
  const residuals: number[] = [];
  for (let y = 4; y < h - 4; y++) {
    for (let x = 4; x < w - 4; x++) {
      const i = y * w + x;
      const gx = (coarse[i + 2] - coarse[i - 2]) / 4;
      const gy = (coarse[i + 2 * w] - coarse[i - 2 * w]) / 4;
      const g = Math.hypot(gx, gy);
      const m = coarse[i];
      if (m < 0.03 || m > 0.97) continue; // clipped regions hide noise
      if (g < 0.012) residuals.push(Math.abs(Y[i] - fine[i]));
    }
  }
  // too few unclipped calm pixels (pure white/black grounds, busy photos): no measurable grain
  const pool = residuals;
  if (pool.length < Math.max(50, n * 0.02)) return 0;
  pool.sort((a, b) => a - b);
  const med = pool[Math.floor(pool.length / 2)];
  // for white noise, |x - box3(x)| has median ~0.636 sigma
  return med / 0.636;
}

// ---------------------------------------------------------------------------
// main per-pin measurement

export async function measurePinMaterials(buffer: Buffer): Promise<PinMaterialMetrics | null> {
  try {
    const base = sharp(buffer, { failOn: "none" }).rotate().flatten({ background: "#ffffff" }).toColorspace("srgb");
    const [{ data, info }, grain, text] = await Promise.all([
      base
        .clone()
        .resize(SIZE, SIZE, { fit: "inside" })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true }),
      base
        .clone()
        .greyscale()
        .resize(GRAIN_SIZE, GRAIN_SIZE, { fit: "inside", withoutEnlargement: true })
        .raw()
        .toBuffer({ resolveWithObject: true }),
      base
        .clone()
        .greyscale()
        .resize(TEXT_SIZE, TEXT_SIZE, { fit: "inside", withoutEnlargement: true })
        .raw()
        .toBuffer({ resolveWithObject: true }),
    ]);
    const w = info.width;
    const h = info.height;
    if (w < 16 || h < 16) return null;
    const p = buildPlanes(data, w, h, info.channels);
    const grainSigma = measureGrain(grain.data, grain.info.width, grain.info.height);
    const textRows = measureTextRows(text.data, text.info.width, text.info.height, text.info.channels);
    return computeMetrics(p, grainSigma, textRows);
  } catch {
    return null;
  }
}

function computeMetrics(p: Planes, grainSigma: number, text: TextRowMetrics): PinMaterialMetrics {
  const { w, h, n } = p;
  const minDim = Math.min(w, h);

  // ---- background & foreground segmentation
  const bg = modelBackground(p);
  const dist = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    dist[i] = Math.hypot(p.r[i] - bg.r[i], p.g[i] - bg.g[i], p.b[i] - bg.b[i]) * 255;
  }
  const T = Math.max(30, bg.residual * 3 + 12);
  const fg = new Uint8Array(n);
  let fgCount = 0;
  for (let i = 0; i < n; i++) {
    if (dist[i] > T) {
      fg[i] = 1;
      fgCount++;
    }
  }
  const fgLabels = labelComponents(fg, w, h);
  const bigFg = fgLabels.comps.filter((c) => c.area >= n * 0.004).sort((a, b) => b.area - a.area);
  const coverageRaw = fgCount / n;
  const borderTouchers = bigFg.filter((c) => {
    let sides = 0;
    for (let k = 0; k < 4; k++) if (c.touchesBorder & (1 << k)) sides++;
    return sides >= 2;
  });
  const touchArea = borderTouchers.reduce((s, c) => s + c.area, 0);
  const isolatedSubject =
    bg.uniformity >= 0.75 && coverageRaw >= 0.015 && coverageRaw <= 0.85 && bigFg.length > 0 && touchArea < fgCount * 0.5;

  // content mask: subject (holes filled) when isolated, otherwise the whole frame
  let content: Uint8Array = new Uint8Array(n).fill(1);
  let subject: Uint8Array = new Uint8Array(n);
  if (isolatedSubject) {
    const keep = new Uint8Array(fgLabels.comps.length);
    for (const c of bigFg) keep[c.label] = 1;
    for (let i = 0; i < n; i++) {
      const l = fgLabels.labels[i];
      if (l >= 0 && keep[l]) subject[i] = 1;
    }
    subject = fillHoles(subject, w, h);
    content = subject;
  }
  let contentCount = 0;
  for (let i = 0; i < n; i++) contentCount += content[i];
  contentCount = Math.max(1, contentCount);
  const subjectCoverage = isolatedSubject ? contentCount / n : 1;

  // ---- derivatives on a lightly smoothed color image
  const rs = boxBlur(p.r, w, h, 1);
  const gs = boxBlur(p.g, w, h, 1);
  const bs = boxBlur(p.b, w, h, 1);
  const Ls = boxBlur(p.L, w, h, 1);
  const grad = new Float32Array(n);
  const lap = new Float32Array(n);
  const gxL = new Float32Array(n);
  const gyL = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      let g2 = 0;
      let l2 = 0;
      for (const ch of [rs, gs, bs]) {
        const gx = (ch[i + 1] - ch[i - 1]) / 2;
        const gy = (ch[i + w] - ch[i - w]) / 2;
        g2 += gx * gx + gy * gy;
        const lp = ch[i + 1] + ch[i - 1] + ch[i + w] + ch[i - w] - 4 * ch[i];
        l2 += lp * lp;
      }
      grad[i] = Math.sqrt(g2 / 3);
      lap[i] = Math.sqrt(l2 / 3);
      gxL[i] = (p.L[i + 1] - p.L[i - 1]) / 2;
      gyL[i] = (p.L[i + w] - p.L[i - w]) / 2;
    }
  }

  // ---- smooth gradient / flat / texture classification (content pixels)
  let flat = 0;
  let texture = 0;
  const smoothMask = new Uint8Array(n);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!content[i]) continue;
      const g = grad[i];
      if (g < 0.005) {
        flat++;
      } else if (g < 0.1) {
        // pixel-level smoothness (used for hue sweeps, gloss surrounds and form shading)
        if (lap[i] <= Math.max(0.006, 0.55 * g)) {
          smoothMask[i] = 1;
        } else {
          texture++;
        }
      }
    }
  }
  const flatShare = flat / contentCount;
  const gradientShare = blockGradientShare(p, content, w, h);
  const textureShare = texture / contentCount;

  // ---- edges: sharpness & axis alignment
  const range = (i: number): number => {
    let lo = 1;
    let hi = 0;
    const x = i % w;
    const y = (i - x) / w;
    for (let dy = -2; dy <= 2; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= h) continue;
      for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx;
        if (xx < 0 || xx >= w) continue;
        const v = p.L[yy * w + xx];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    return hi - lo;
  };
  let edgeCount = 0;
  let sharpSum = 0;
  let axisEdges = 0;
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      const gx = gxL[i];
      const gy = gyL[i];
      const g = Math.hypot(gx, gy);
      if (g < 0.06) continue;
      // keep only gradient maxima along the dominant axis
      if (Math.abs(gx) >= Math.abs(gy)) {
        if (g < Math.hypot(gxL[i - 1], gyL[i - 1]) || g < Math.hypot(gxL[i + 1], gyL[i + 1])) continue;
      } else if (g < Math.hypot(gxL[i - w], gyL[i - w]) || g < Math.hypot(gxL[i + w], gyL[i + w])) {
        continue;
      }
      const rg = range(i);
      if (rg < 0.15) continue;
      edgeCount++;
      // central difference across an ideal step equals half the step height
      sharpSum += Math.min(1, (2 * g) / rg);
      const ratio = Math.min(Math.abs(gx), Math.abs(gy)) / (Math.max(Math.abs(gx), Math.abs(gy)) + 1e-6);
      if (ratio < 0.27) axisEdges++;
    }
  }
  const edgeDensity = edgeCount / n;
  const edgeSharpness = edgeCount ? sharpSum / edgeCount : 0;
  const softFocus = 1 - edgeSharpness * clamp01(edgeDensity / 0.012);
  const axisAlignment = edgeCount > 20 ? axisEdges / edgeCount : 0.5;

  // ---- specular highlights
  const localMean = boxBlur(p.L, w, h, 7);
  const spec = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const lift = p.L[i] - localMean[i];
    // classic specular: bright and desaturated (near the gray axis), above its surround;
    // colored sheen on jelly/glass materials: a stronger luminance peak at any saturation
    if ((p.V[i] >= 0.8 && p.S[i] <= 0.28 && lift >= 0.04) || (p.V[i] >= 0.7 && lift >= 0.1)) spec[i] = 1;
  }
  const specLabels = labelComponents(spec, w, h);
  let glossyMass = 0;
  let specularPixels = 0;
  const maxBlob = n * 0.025;
  {
    for (const c of specLabels.comps) {
      if (c.area < 2 || c.area > maxBlob || c.touchesBorder) continue;
      // ring statistics via a BFS restricted to a padded bounding box
      const pad = 5;
      const x0 = Math.max(0, c.x0 - pad);
      const y0 = Math.max(0, c.y0 - pad);
      const x1 = Math.min(w - 1, c.x1 + pad);
      const y1 = Math.min(h - 1, c.y1 + pad);
      const bw = x1 - x0 + 1;
      const bh = y1 - y0 + 1;
      const local = new Uint8Array(bw * bh);
      let blobL = 0;
      let blobS = 0;
      for (let y = c.y0; y <= c.y1; y++) {
        for (let x = c.x0; x <= c.x1; x++) {
          const i = y * w + x;
          if (specLabels.labels[i] === c.label) {
            local[(y - y0) * bw + (x - x0)] = 1;
            blobL += p.L[i];
            blobS += p.S[i];
          }
        }
      }
      blobL /= c.area;
      blobS /= c.area;
      const d = bfsDistance(local, bw, bh, 5);
      let r2 = 0;
      let n2 = 0;
      let r5 = 0;
      let n5 = 0;
      let ringC = 0;
      let ringSmooth = 0;
      let nr = 0;
      for (let yy = 0; yy < bh; yy++) {
        for (let xx = 0; xx < bw; xx++) {
          const dd = d[yy * bw + xx];
          const i = (yy + y0) * w + (xx + x0);
          if (dd >= 2 && dd <= 5) {
            ringSmooth += smoothMask[i] || grad[i] < 0.005 ? 1 : 0;
            nr++;
          }
          if (dd === 2) {
            r2 += p.L[i];
            n2++;
          } else if (dd === 5) {
            r5 += p.L[i];
            ringC += p.C[i];
            n5++;
          }
        }
      }
      if (!n2 || !n5) continue;
      r2 /= n2;
      r5 /= n5;
      ringC /= n5;
      const contrast = blobL - r5;
      if (contrast < 0.1) continue;
      // soft falloff: two pixels out the highlight is still well above the surround
      // (resampling alone leaves ~10% of the step two pixels out for hard edges)
      const softness = clamp01(((r2 - r5) / contrast - 0.1) / 0.4);
      // highlights on colored or dark material read as gloss; on white paper they don't exist
      const support = clamp01(contrast / 0.3) * (ringC > 0.05 || r5 < 0.6 ? 1 : 0.5);
      // specular reflection needs a smooth surface around it; textured surrounds (foliage,
      // fabric, busy photos) produce bright speckles that are not gloss
      const surface = nr ? clamp01(ringSmooth / nr / 0.6) : 0;
      // colored peaks count a little less than near-white specular cores
      const whiteness = 1 - 0.4 * clamp01((blobS - 0.28) / 0.5);
      glossyMass += c.area * softness * support * surface * whiteness;
      specularPixels += c.area;
    }
  }
  const specularShare = specularPixels / contentCount;
  const glossiness = 1 - Math.exp(-glossyMass / (contentCount * 0.005));

  // ---- hue sweep / iridescence
  // hue measured on blurred OKLab a/b planes so chroma noise does not read as a sweep
  const aPl = new Float32Array(n);
  const bPl = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const rad = (p.H[i] * Math.PI) / 180;
    aPl[i] = p.C[i] * Math.cos(rad);
    bPl[i] = p.C[i] * Math.sin(rad);
  }
  const aB = boxBlur(aPl, w, h, 1);
  const bB = boxBlur(bPl, w, h, 1);
  const hueAt = (i: number) => {
    const hh = (Math.atan2(bB[i], aB[i]) * 180) / Math.PI;
    return hh < 0 ? hh + 360 : hh;
  };
  const chromaAt = (i: number) => Math.hypot(aB[i], bB[i]);
  const sweepHist = new Float32Array(12);
  let sweepPixels = 0;
  const hueHist = new Float32Array(12);
  let chromaticCount = 0;
  let vivid = 0;
  let neutral = 0;
  let chromaSum = 0;
  const STEP = 3;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!content[i]) continue;
      const c = p.C[i];
      chromaSum += c;
      if (c >= 0.15) vivid++;
      if (c < 0.03) neutral++;
      if (c >= 0.05 && p.L[i] > 0.15) {
        hueHist[Math.floor(p.H[i] / 30) % 12] += 1;
        chromaticCount++;
      }
      if (!smoothMask[i] || p.L[i] < 0.15) continue;
      if (x < STEP || y < STEP || x >= w - STEP || y >= h - STEP) continue;
      // a sweep is a consistent, monotonic hue change across a smooth run of pixels
      // (i-STEP -> i -> i+STEP), not pixel-to-pixel hue jitter
      let best = 0;
      for (const off of [STEP, STEP * w]) {
        const a = i - off;
        const b = i + off;
        if (!smoothMask[a] || !smoothMask[b]) continue;
        if (chromaAt(a) < 0.06 || chromaAt(i) < 0.06 || chromaAt(b) < 0.06) continue;
        const total = hueDiff(hueAt(a), hueAt(b));
        const parts = hueDiff(hueAt(a), hueAt(i)) + hueDiff(hueAt(i), hueAt(b));
        if (total >= 4 && total <= 90 && parts <= total * 1.25 + 1) best = Math.max(best, total);
      }
      if (best > 0) {
        sweepPixels++;
        sweepHist[Math.floor(hueAt(i) / 30) % 12] += 1;
      }
    }
  }
  const entropy = (hist: Float32Array): number => {
    let total = 0;
    for (const v of hist) total += v;
    if (!total) return 0;
    let e = 0;
    for (const v of hist) {
      if (!v) continue;
      const q = v / total;
      e -= q * Math.log2(q);
    }
    return e;
  };
  const sweepShare = sweepPixels / contentCount;
  const sweepEntropy = entropy(sweepHist);
  const iridescence = Math.sqrt(clamp01(sweepShare / 0.05) * clamp01((sweepEntropy - 1) / 1.3));
  let hueCount = 0;
  for (const v of hueHist) if (chromaticCount && v / chromaticCount >= 0.06) hueCount++;
  const vividShare = vivid / contentCount;
  const neutralShare = neutral / contentCount;
  const meanChroma = chromaSum / contentCount;

  // ---- subject core, shape, rim light, halo depth
  let shape: ShapeMetrics | null = null;
  let rimLight = 0;
  let interiorSoftness = 0;
  let shadow = 0;
  let glow = 0;
  let shading = 0;
  if (isolatedSubject) {
    // The dominant form is searched at three foreground thresholds: the loosest
    // mask includes soft glows/shadows (inflating corners), the strictest may keep
    // only a glyph. Prefer the strictest mask that still fits a rounded-rectangle
    // family and keeps a reasonable share of the subject area.
    const Thi = Math.max(T * 2, 70);
    const thresholds = [Thi * 2, Thi * 1.5, Thi, (T + Thi) / 2, T];
    const candidates = thresholds.flatMap((thr) => [
      shapeCandidate(subject, dist, thr, w, h, 0),
      shapeCandidate(subject, dist, thr, w, h, 1),
    ]);
    const loose = candidates[candidates.length - 1];
    let chosen = candidates.find(
      (c) => c.results.length > 0 && c.fitError <= 0.075 && c.area >= loose.area * 0.35,
    );
    if (!chosen) {
      const fitted = candidates.filter((c) => c.results.length > 0 && c.area >= loose.area * 0.2);
      chosen = fitted.sort((a, b) => a.fitError - b.fitError)[0] ?? loose;
    }
    const filledCore = chosen.area >= contentCount * 0.15 ? chosen.union : subject;
    let coreCount = 0;
    for (let i = 0; i < n; i++) coreCount += filledCore[i];
    const shapeResults = chosen.results;
    if (shapeResults.length) {
      // area-weighted median for ratio and exponent, mean for fit error
      const byRatio = [...shapeResults].sort((a, b) => a.ratio - b.ratio);
      const totalArea = byRatio.reduce((s, r) => s + r.area, 0);
      let acc = 0;
      let pick = byRatio[0];
      for (const r of byRatio) {
        acc += r.area;
        pick = r;
        if (acc >= totalArea / 2) break;
      }
      shape = {
        cornerRadiusRatio: round3(pick.ratio),
        superellipseN: round3(pick.n),
        fitError: round3(chosen.fitError),
        shapeClass: classifyShape(pick.ratio, chosen.fitError),
        shapeCount: shapeResults.length,
      };
    }

    // rim light & interior softness on the filled core
    const inner = innerDistance(filledCore, w, h, 9);
    let band = 0;
    let rimHits = 0;
    let interiorCount = 0;
    let interiorLap = 0;
    let interiorSmooth = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const d = inner[i];
        if (!filledCore[i]) continue;
        if (d >= 4) {
          interiorCount++;
          interiorLap += lap[i];
          if (smoothMask[i]) interiorSmooth++;
        }
        if (d !== 2 && d !== 3) continue;
        band++;
        let s = 0;
        let k = 0;
        for (let dy = -4; dy <= 4; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -4; dx <= 4; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= w) continue;
            const j = yy * w + xx;
            if (inner[j] >= 5 && inner[j] <= 8) {
              s += p.L[j];
              k++;
            }
          }
        }
        if (k && p.L[i] - s / k > 0.06) rimHits++;
      }
    }
    rimLight = band ? rimHits / band : 0;
    interiorSoftness = interiorCount ? 1 - clamp01(interiorLap / interiorCount / 0.03) : 0;
    shading = interiorCount ? interiorSmooth / interiorCount : 0;

    // halo profile outside the core: signed lightness difference vs background model
    const objSize = Math.sqrt(coreCount);
    const D = Math.max(6, Math.min(Math.round(objSize * 0.18), Math.round(minDim * 0.12)));
    const outer = bfsDistance(filledCore, w, h, D);
    const ringSum = new Float64Array(D + 1);
    const ringN = new Float64Array(D + 1);
    for (let i = 0; i < n; i++) {
      const d = outer[i];
      if (d < 2) continue;
      const bgL = 0.2126 * bg.r[i] + 0.7152 * bg.g[i] + 0.0722 * bg.b[i];
      const pxL = 0.2126 * p.r[i] + 0.7152 * p.g[i] + 0.0722 * p.b[i];
      ringSum[d] += pxL - bgL;
      ringN[d]++;
    }
    const bandMean = (from: number, to: number) => {
      let s = 0;
      let c = 0;
      for (let d = from; d <= to; d++) {
        s += ringSum[d];
        c += ringN[d];
      }
      return c ? s / c : 0;
    };
    const near = bandMean(2, Math.max(3, Math.round(D / 3)));
    const far = bandMean(Math.round((2 * D) / 3), D);
    const nearMag = Math.abs(near);
    const falloff = nearMag > 1e-4 ? clamp01((nearMag - Math.abs(far)) / nearMag) : 0;
    const halo = clamp01((nearMag - 0.01) / 0.08) * (0.4 + 0.6 * falloff);
    if (near < 0) shadow = halo;
    else glow = halo;
  }
  const glassiness = clamp01(rimLight / 0.3) * (0.35 + 0.65 * interiorSoftness) * (isolatedSubject ? 1 : 0);
  // two independent elevation cues combined as a probabilistic OR: cast halo and form shading
  const depth = isolatedSubject ? clamp01(1 - (1 - Math.max(shadow, glow)) * (1 - shading)) : 0;
  const roundness = shape ? clamp01(shape.cornerRadiusRatio / 0.5) : 0;

  // ---- grain
  const grainNoise = clamp01((grainSigma - 0.006) / 0.03);

  // ---- line art: thin ink strokes on a uniform ground
  let lineArt = 0;
  if (bg.uniformity >= 0.5 && coverageRaw > 0.004 && coverageRaw < 0.5) {
    const inkDist = innerDistance(fg, w, h, 4);
    let thin = 0;
    for (let i = 0; i < n; i++) if (fg[i] && inkDist[i] <= 2) thin++;
    const thinShare = thin / Math.max(1, fgCount);
    lineArt = clamp01((thinShare - 0.45) / 0.4) * clamp01((0.5 - coverageRaw) / 0.25) * clamp01(bg.uniformity);
  }

  // ---- color statistics (Athitsos prevalent color / color count)
  const bins = new Uint32Array(4096);
  for (let i = 0; i < n; i++) {
    const k = ((p.r[i] * 15.999) << 8) | ((p.g[i] * 15.999) << 4) | (p.b[i] * 15.999);
    bins[k]++;
  }
  const counts = Array.from(bins).filter((v) => v > 1).sort((a, b) => b - a);
  const prevalentColorCoverage = counts.slice(0, 8).reduce((s, v) => s + v, 0) / n;
  const colorRichness = clamp01(Math.log2(Math.max(1, counts.length)) / 11);

  // ---- composition
  let centeredSubject: number;
  if (isolatedSubject) {
    let sx = 0;
    let sy = 0;
    let x0 = w;
    let y0 = h;
    let x1 = 0;
    let y1 = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!content[y * w + x]) continue;
        sx += x;
        sy += y;
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    }
    const cx = sx / contentCount / (w - 1);
    const cy = sy / contentCount / (h - 1);
    const off = Math.hypot(cx - 0.5, cy - 0.5) / 0.5;
    const margin = Math.min(x0 / w, y0 / h, (w - 1 - x1) / w, (h - 1 - y1) / h);
    centeredSubject = (1 - clamp01(off / 0.35)) * clamp01(margin / 0.04 + 0.25) * (subjectCoverage < 0.85 ? 1 : 0.5);
  } else {
    // gradient energy concentrated in the central quarter of the frame (uniform = 0.25)
    let total = 0;
    let central = 0;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const e = grad[y * w + x];
        total += e;
        if (x >= w / 4 && x < (3 * w) / 4 && y >= h / 4 && y < (3 * h) / 4) central += e;
      }
    }
    centeredSubject = total ? clamp01((central / total - 0.3) / 0.4) * 0.8 : 0;
  }
  const symmetry = measureSymmetry(Ls, content, isolatedSubject, w, h);

  // ---- medium & finish votes
  const mediumScores = scoreMedium({
    edgeSharpness,
    textGlyphs: Math.log1p(text.glyphs),
    lineArt,
    rimLight,
    grainNoise,
    depth,
    shortRowShare: text.shortRowShare,
    textSpread: text.spread,
  });
  let mediumClass: ConcreteMedium = "photo";
  for (const k of Object.keys(mediumScores) as ConcreteMedium[]) {
    if (mediumScores[k] > mediumScores[mediumClass]) mediumClass = k;
  }

  const finishClass = classifyFinish({
    glossiness,
    glassiness,
    grainNoise,
    neutralShare,
    shading,
    groundLightness: bg.lightness,
    meanChroma,
  });

  return {
    width: w,
    height: h,
    backgroundUniformity: round3(bg.uniformity),
    groundLightness: round3(bg.lightness),
    isolatedSubject,
    subjectCoverage: round3(subjectCoverage),
    glossiness: round3(glossiness),
    specularShare: round3(specularShare),
    gradientShare: round3(gradientShare),
    flatShare: round3(flatShare),
    textureShare: round3(textureShare),
    iridescence: round3(iridescence),
    glassiness: round3(glassiness),
    rimLight: round3(rimLight),
    softFocus: round3(softFocus),
    edgeSharpness: round3(edgeSharpness),
    depth: round3(depth),
    shadow: round3(shadow),
    glow: round3(glow),
    shading: round3(shading),
    shape,
    roundness: round3(roundness),
    grainNoise: round3(grainNoise),
    grainSigma: round3(grainSigma),
    lineArt: round3(lineArt),
    vividShare: round3(vividShare),
    neutralShare: round3(neutralShare),
    meanChroma: round3(meanChroma),
    hueCount,
    prevalentColorCoverage: round3(prevalentColorCoverage),
    colorRichness: round3(colorRichness),
    axisAlignment: round3(axisAlignment),
    textGlyphs: text.glyphs,
    textSpread: round3(text.spread),
    shortRowShare: round3(text.shortRowShare),
    centeredSubject: round3(centeredSubject),
    symmetry: round3(symmetry),
    mediumScores,
    mediumClass,
    finishClass,
  };
}

function classifyFinish(
  m: {
  glossiness: number;
  glassiness: number;
  grainNoise: number;
  neutralShare: number;
  shading: number;
  groundLightness: number;
  meanChroma: number;
  },
  /** per-pin evidence is concentrated; board averages are diluted by pins without the cue */
  scale = 1,
): FinishClass {
  if (m.glassiness >= 0.4 * scale && m.glassiness >= m.glossiness * 0.8) return "glass";
  if (m.glossiness >= 0.35 * scale) {
    // chrome/metal: glossy, achromatic and strongly shaded
    if (m.meanChroma < 0.035 && m.shading >= 0.25) return "metallic";
    return "glossy";
  }
  if (m.grainNoise >= 0.4 * scale) {
    return m.groundLightness >= 0.75 && m.meanChroma < 0.06 ? "paper" : "grainy";
  }
  return "matte";
}

type MediumEvidence = Record<
  "edgeSharpness" | "textGlyphs" | "lineArt" | "rimLight" | "grainNoise" | "depth" | "shortRowShare" | "textSpread",
  number
>;

/**
 * Multinomial logistic weights fitted on 350 hand-labelled pins from 22 public boards and chosen by
 * holding out one board at a time. Brand sheets and logos were labelled as typography.
 */
const MEDIUM_WEIGHTS: Record<ConcreteMedium, MediumEvidence & { bias: number }> = {
  photo: { edgeSharpness: -28.235, textGlyphs: -0.098, lineArt: -0.814, rimLight: -3.508, grainNoise: 1.095, depth: -0.466, shortRowShare: 0.152, textSpread: 0.585, bias: 23.988 },
  "3d-render": { edgeSharpness: -6.391, textGlyphs: -0.358, lineArt: -3.399, rimLight: 2.809, grainNoise: 0.421, depth: 1.723, shortRowShare: -1.157, textSpread: -0.365, bias: 7.116 },
  illustration: { edgeSharpness: 4.72, textGlyphs: -0.211, lineArt: 0.699, rimLight: 0.698, grainNoise: 2.495, depth: -1.271, shortRowShare: 0.165, textSpread: -4.284, bias: -2.772 },
  ui: { edgeSharpness: 14.644, textGlyphs: 0.172, lineArt: 1.519, rimLight: -2.26, grainNoise: -3.646, depth: 1.649, shortRowShare: 1.746, textSpread: 5.762, bias: -14.953 },
  typography: { edgeSharpness: 15.262, textGlyphs: 0.495, lineArt: 1.996, rimLight: 2.261, grainNoise: -0.366, depth: -1.635, shortRowShare: -0.906, textSpread: -1.698, bias: -13.379 },
};

function scoreMedium(evidence: MediumEvidence): Record<ConcreteMedium, number> {
  const media = Object.keys(MEDIUM_WEIGHTS) as ConcreteMedium[];
  const signals = Object.keys(evidence) as (keyof MediumEvidence)[];
  const logits = media.map((m) => signals.reduce((sum, k) => sum + MEDIUM_WEIGHTS[m][k] * evidence[k], MEDIUM_WEIGHTS[m].bias));
  const top = Math.max(...logits);
  const total = logits.reduce((sum, v) => sum + Math.exp(v - top), 0);
  return Object.fromEntries(media.map((m, i) => [m, round3(Math.exp(logits[i] - top) / total)])) as Record<ConcreteMedium, number>;
}

interface TextRow {
  glyphs: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Tallest glyph in the row. */
  height: number;
}

interface TextRowMetrics {
  glyphs: number;
  spread: number;
  shortRowShare: number;
}

/** Finds rows of small text: glyphs or short words of similar height that follow each other on one line. */
function measureTextRows(gray: Buffer, w: number, h: number, channels: number): TextRowMetrics {
  const n = w * h;
  const L = new Float32Array(n);
  for (let i = 0; i < n; i++) L[i] = gray[i * channels] / 255;
  const localMean = boxBlur(L, w, h, 9);
  const rows: TextRow[] = [];
  for (const polarity of [1, -1]) {
    const ink = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (polarity * (L[i] - localMean[i]) > 0.09) ink[i] = 1;
    const glyphs = labelComponents(ink, w, h).comps.filter((c) => {
      const cw = c.x1 - c.x0 + 1;
      const ch = c.y1 - c.y0 + 1;
      // solid blocks fill their box, hairlines barely cover it
      return ch >= 4 && ch <= 14 && cw <= ch * 9 && c.area >= ch * 1.2 && c.area <= cw * ch * 0.85 && !c.touchesBorder;
    });
    rows.push(...groupTextRows(glyphs));
  }
  if (rows.length === 0) return { glyphs: 0, spread: 0, shortRowShare: 0 };

  const cells = new Set<number>();
  let glyphs = 0;
  let short = 0;
  for (const r of rows) {
    glyphs += r.glyphs;
    if (r.x1 - r.x0 + 1 < r.height * 9) short++;
    const col = Math.floor(((r.x0 + r.x1) / 2 / w) * 8);
    const row = Math.floor(((r.y0 + r.y1) / 2 / h) * 8);
    cells.add(row * 8 + col);
  }
  return { glyphs, spread: cells.size / 64, shortRowShare: short / rows.length };
}

function groupTextRows(glyphs: Component[]): TextRow[] {
  const rows: TextRow[] = [];
  for (const g of [...glyphs].sort((a, b) => a.x0 - b.x0)) {
    const height = g.y1 - g.y0 + 1;
    let nearest: TextRow | null = null;
    let nearestGap = Infinity;
    for (let k = rows.length - 1; k >= 0; k--) {
      const r = rows[k];
      const gap = g.x0 - r.x1;
      if (gap > r.height * 1.3 || gap < -r.height || gap >= nearestGap) continue;
      const small = Math.min(height, r.height);
      if (Math.max(height, r.height) / small > 1.9) continue;
      if (Math.min(g.y1, r.y1) - Math.max(g.y0, r.y0) + 1 < small * 0.55) continue;
      nearest = r;
      nearestGap = gap;
    }
    if (nearest) {
      nearest.glyphs++;
      nearest.x1 = Math.max(nearest.x1, g.x1);
      nearest.y0 = Math.min(nearest.y0, g.y0);
      nearest.y1 = Math.max(nearest.y1, g.y1);
      nearest.height = Math.max(nearest.height, height);
    } else {
      rows.push({ glyphs: 1, x0: g.x0, y0: g.y0, x1: g.x1, y1: g.y1, height });
    }
  }
  return rows.filter((r) => {
    const length = r.x1 - r.x0 + 1;
    if (r.y1 - r.y0 + 1 > r.height * 1.7) return false;
    return (r.glyphs >= 3 && length >= r.height * 2) || (r.glyphs >= 2 && length >= r.height * 3.5);
  });
}

function measureSymmetry(
  Ls: Float32Array,
  content: Uint8Array,
  isolated: boolean,
  w: number,
  h: number,
): number {
  let x0 = 0;
  let y0 = 0;
  let x1 = w - 1;
  let y1 = h - 1;
  if (isolated) {
    x0 = w;
    y0 = h;
    x1 = 0;
    y1 = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!content[y * w + x]) continue;
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    }
    if (x1 <= x0 || y1 <= y0) return 0;
  }
  const blurred = boxBlur(Ls, w, h, 2);
  let mean = 0;
  let count = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    mean += blurred[y * w + x];
    count++;
  }
  mean /= Math.max(1, count);
  let mad = 0;
  let dv = 0;
  let dh = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const v = blurred[y * w + x];
      mad += Math.abs(v - mean);
      dv += Math.abs(v - blurred[y * w + (x1 - (x - x0))]);
      dh += Math.abs(v - blurred[(y1 - (y - y0)) * w + x]);
    }
  }
  mad /= Math.max(1, count);
  if (mad < 0.004) return 0.5; // featureless field: symmetry is undefined, report neutral
  // for unrelated pixel pairs E|a-b| is ~1.4x the mean absolute deviation
  const sv = 1 - dv / count / (1.4 * mad);
  const sh = 1 - dh / count / (1.4 * mad);
  return clamp01(Math.max(sv, sh));
}

// ---------------------------------------------------------------------------
// aggregation

function vote<K extends string>(items: K[]): { winner: K | null; votes: Partial<Record<K, number>>; share: number } {
  const votes: Partial<Record<K, number>> = {};
  for (const k of items) votes[k] = (votes[k] ?? 0) + 1;
  let winner: K | null = null;
  let best = 0;
  for (const k of Object.keys(votes) as K[]) {
    const v = votes[k] ?? 0;
    if (v > best) {
      best = v;
      winner = k;
    }
  }
  return { winner, votes, share: items.length ? best / items.length : 0 };
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function aggregateMaterials(perPin: PinMaterialMetrics[]): MaterialSignals {
  const pins = perPin.filter(Boolean);
  if (pins.length === 0) {
    return {
      sampleCount: 0,
      glossiness: 0,
      specularShare: 0,
      gradientShare: 0,
      flatShare: 0,
      textureShare: 0,
      iridescence: 0,
      glassiness: 0,
      softFocus: 0,
      depth: 0,
      shadow: 0,
      glow: 0,
      roundness: 0,
      cornerRadiusRatio: null,
      superellipseN: null,
      shapeClass: "none",
      shapeVotes: {},
      grainNoise: 0,
      lineArt: 0,
      vividShare: 0,
      neutralShare: 0,
      meanChroma: 0,
      hueCount: 0,
      groundLightness: 0.5,
      isolatedSubjectShare: 0,
      centeredSubject: 0,
      symmetry: 0,
      mediumClass: "mixed",
      mediumVotes: {},
      finishClass: "matte",
      finishVotes: {},
    };
  }
  const avgRaw = (fn: (m: PinMaterialMetrics) => number) => pins.reduce((s, m) => s + fn(m), 0) / pins.length;
  const avg = (fn: (m: PinMaterialMetrics) => number) => round3(avgRaw(fn));
  // a board-level form claim needs shapes measured on at least 30% of pins;
  // otherwise (edge-to-edge photo boards) a few incidental blobs would speak for the board
  const shapedAll = pins.filter((m) => m.shape);
  const shaped = shapedAll.length >= Math.max(1, pins.length * 0.3) ? shapedAll : [];
  const ratios = shaped.map((m) => m.shape!.cornerRadiusRatio);
  const exps = shaped.map((m) => m.shape!.superellipseN);
  const shapeVote = vote(shaped.map((m) => m.shape!.shapeClass));
  const shapeVotesAll = vote(shapedAll.map((m) => m.shape!.shapeClass)).votes;
  const mediumVote = vote(pins.map((m) => m.mediumClass));
  const finishVote = vote(pins.map((m) => m.finishClass));
  const cornerRadiusRatio = ratios.length ? round3(median(ratios)) : null;

  return {
    sampleCount: pins.length,
    glossiness: avg((m) => m.glossiness),
    specularShare: avg((m) => m.specularShare),
    gradientShare: avg((m) => m.gradientShare),
    flatShare: avg((m) => m.flatShare),
    textureShare: avg((m) => m.textureShare),
    iridescence: avg((m) => m.iridescence),
    glassiness: avg((m) => m.glassiness),
    softFocus: avg((m) => m.softFocus),
    depth: avg((m) => m.depth),
    shadow: avg((m) => m.shadow),
    glow: avg((m) => m.glow),
    roundness: cornerRadiusRatio === null ? 0 : round3(clamp01(cornerRadiusRatio / 0.5)),
    cornerRadiusRatio,
    superellipseN: exps.length ? round3(median(exps)) : null,
    shapeClass: shapeVote.winner ?? "none",
    shapeVotes: shapeVotesAll,
    grainNoise: avg((m) => m.grainNoise),
    lineArt: avg((m) => m.lineArt),
    vividShare: avg((m) => m.vividShare),
    neutralShare: avg((m) => m.neutralShare),
    meanChroma: avg((m) => m.meanChroma),
    hueCount: Math.round(median(pins.map((m) => m.hueCount))),
    groundLightness: avg((m) => m.groundLightness),
    isolatedSubjectShare: round3(pins.filter((m) => m.isolatedSubject).length / pins.length),
    centeredSubject: avg((m) => m.centeredSubject),
    symmetry: avg((m) => m.symmetry),
    // a board needs a clear plurality (>= 40%) to claim one medium
    mediumClass: mediumVote.winner && mediumVote.share >= 0.4 ? mediumVote.winner : "mixed",
    mediumVotes: mediumVote.votes,
    // the board finish is classified from the averaged evidence, not a per-pin plurality
    finishClass: classifyFinish({
      glossiness: avgRaw((m) => m.glossiness),
      glassiness: avgRaw((m) => m.glassiness),
      grainNoise: avgRaw((m) => m.grainNoise),
      neutralShare: avgRaw((m) => m.neutralShare),
      shading: avgRaw((m) => m.shading),
      groundLightness: avgRaw((m) => m.groundLightness),
      meanChroma: avgRaw((m) => m.meanChroma),
    }, 0.7),
    finishVotes: finishVote.votes,
  };
}
