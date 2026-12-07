/**
 * Board-level palette extraction.
 *
 * The legacy analyzer quantizes every pixel of every pin together and keeps the
 * largest clusters, so backgrounds win and the board's colour character is lost.
 * This module separates the two questions a design system asks of a moodboard:
 *
 *  1. Neutrals (ground / surface / ink / muted): honest area shares from a
 *     weighted k-means over all pixels in OKLab, where each pin counts equally and
 *     border-connected background pixels are tracked so the ground is the colour
 *     pins actually sit on.
 *  2. Accents: per-pin k-means over chromatic pixels only, weighted by chroma and
 *     "subject-ness" (not background, centre-biased), then a cross-pin consensus
 *     that ranks colour families by chroma x recurrence across pins x
 *     subject-ness, with area only as a softened factor. This follows the idea
 *     behind Material Color Utilities' Score (filter low chroma and tiny
 *     proportions, reward chroma, then enforce hue separation), adapted to many
 *     images instead of one.
 *
 * It also reports observed gradients (stops sampled along the hue or lightness
 * ordering of connected chromatic regions), a chroma-weighted hue-family
 * entropy, a chroma profile of subject vs background, a temperature bias and a
 * harmony label derived from the accent hues.
 *
 * Deterministic (seeded k-means++), bounded work (pins are sampled at <= 64x64)
 * and never throws: failures degrade to an empty extraction.
 */
import sharp from "sharp";
import type { OklchColor, PaletteSwatch } from "../types.js";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type HueFamily =
  | "pink"
  | "red"
  | "orange"
  | "brown"
  | "amber"
  | "yellow"
  | "lime"
  | "green"
  | "teal"
  | "cyan"
  | "azure"
  | "blue"
  | "violet"
  | "magenta"
  | "neutral";

export interface PaletteColor {
  hex: string;
  oklch: OklchColor;
}

export interface NeutralSwatch extends PaletteColor {
  role: "ground" | "surface" | "ink" | "muted";
  /** Fraction (0..1) of the board's area, every pin weighted equally. */
  share: number;
  /** Fraction (0..1) of this colour's pixels that are border-connected background. */
  backgroundShare: number;
  /** Fraction (0..1) of pins where this colour covers at least 2% of the pin. */
  pinCoverage: number;
}

export interface AccentSwatch extends PaletteColor {
  /** Fraction (0..1) of the board's area. Usually small: accents are not ranked by area. */
  share: number;
  /** Fraction (0..1) of sampled pins that contain this colour family. */
  pinCoverage: number;
  pinCount: number;
  /** 0..1, how much of this colour sits on subjects rather than backgrounds. */
  subjectness: number;
  hueFamily: HueFamily;
  /** Relative ranking score (chroma x recurrence x subject-ness x softened area). */
  score: number;
}

export interface GradientStop extends PaletteColor {
  /** 0..1 position along the observed ramp. */
  position: number;
}

export interface GradientSample {
  stops: GradientStop[];
  /** hue-sweep: the ramp travels through hues. tonal: one hue family, light to dark. */
  kind: "hue-sweep" | "tonal";
  /** Degrees of hue travelled between the first and last stop. */
  hueSpan: number;
  /** Index into the input buffers of the pin where this ramp was best observed. */
  pinIndex: number;
  /** Number of pins showing a similar ramp. */
  recurrence: number;
  score: number;
}

export interface ChromaProfile {
  subjectMedian: number;
  subjectP90: number;
  backgroundMedian: number;
  backgroundP90: number;
  /** Fraction (0..1) of board pixels with OKLCH chroma >= 0.06. */
  chromaticShare: number;
  /** Fraction (0..1) of board pixels not classified as border-connected background. */
  subjectShare: number;
}

export type HarmonyLabel =
  | "neutral"
  | "neutral-with-pop"
  | "monochrome"
  | "analogous"
  | "complementary"
  | "triadic"
  | "rainbow"
  | "iridescent"
  | "mixed";

export interface PaletteExtraction {
  sampledPins: number;
  neutrals: NeutralSwatch[];
  accents: AccentSwatch[];
  gradients: GradientSample[];
  /**
   * 0..1 hue diversity: perplexity of the chroma-weighted 12-sector hue histogram
   * ((e^H - 1) / 11, so one family -> 0 and all twelve -> 1), damped when less
   * than 15% of the board is chromatic so muted boards cannot look diverse.
   */
  hueDiversity: number;
  /** Chroma-weighted mass per hue family, descending, normalized to sum 1. */
  hueFamilies: Array<{ family: HueFamily; weight: number }>;
  chromaProfile: ChromaProfile;
  /** -1 (cool) .. +1 (warm), chroma-weighted cos(hue - 50deg). */
  temperatureBias: number;
  temperature: "warm" | "cool" | "neutral";
  harmony: HarmonyLabel;
  /** Backward-compatible swatches (<= 8): ground first, then surface, ink, accents, muted. */
  palette: PaletteSwatch[];
}

export interface ExtractPaletteOptions {
  /** Longest side of the per-pin sample grid. Default 64. */
  sampleSize?: number;
  /** Maximum accents to return. Default 5. */
  maxAccents?: number;
  /** Maximum gradients to return. Default 3. */
  maxGradients?: number;
  /** Maximum legacy palette swatches. Default 8. */
  maxSwatches?: number;
}

// ---------------------------------------------------------------------------
// Colour math (OKLab, Björn Ottosson)
// ---------------------------------------------------------------------------

const SRGB_TO_LINEAR = new Float64Array(256);
for (let i = 0; i < 256; i++) {
  const v = i / 255;
  SRGB_TO_LINEAR[i] = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

type Lab = [number, number, number];

function rgbToLab(r: number, g: number, b: number): Lab {
  const lr = SRGB_TO_LINEAR[r];
  const lg = SRGB_TO_LINEAR[g];
  const lb = SRGB_TO_LINEAR[b];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function labToRgb(L: number, a: number, b: number): [number, number, number] {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return lin.map((v) => {
    const c = Math.max(0, Math.min(1, v));
    const g = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
    return Math.round(Math.max(0, Math.min(1, g)) * 255);
  }) as [number, number, number];
}

function hueOf(a: number, b: number): number {
  let h = (Math.atan2(b, a) * 180) / Math.PI;
  if (h < 0) h += 360;
  return h;
}

function hueDiff(h1: number, h2: number): number {
  const d = Math.abs(h1 - h2) % 360;
  return d > 180 ? 360 - d : d;
}

function toColor(L: number, a: number, b: number): PaletteColor {
  const [r, g, bl] = labToRgb(L, a, b);
  // Report OKLCH of the gamut-clipped colour so hex and oklch agree.
  const [L2, a2, b2] = rgbToLab(r, g, bl);
  const c = Math.hypot(a2, b2);
  return {
    hex: "#" + [r, g, bl].map((v) => v.toString(16).padStart(2, "0")).join(""),
    oklch: {
      l: Number(L2.toFixed(3)),
      c: Number(c.toFixed(3)),
      h: Number((c < 0.004 ? 0 : hueOf(a2, b2)).toFixed(1)),
    },
  };
}

export function hueFamilyOf(oklch: OklchColor): HueFamily {
  const { l, c, h } = oklch;
  if (c < 0.035) return "neutral";
  if (h >= 20 && h < 95 && l < 0.5 && c < 0.13) return "brown";
  if (h >= 345 || h < 15) return "pink";
  if (h < 45) return "red";
  if (h < 70) return "orange";
  if (h < 95) return "amber";
  if (h < 115) return "yellow";
  if (h < 135) return "lime";
  if (h < 162) return "green";
  if (h < 182) return "teal";
  if (h < 218) return "cyan";
  if (h < 248) return "azure";
  if (h < 278) return "blue";
  if (h < 312) return "violet";
  return "magenta";
}

// ---------------------------------------------------------------------------
// Deterministic weighted k-means (k-means++ init, seeded)
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

interface KMeansResult {
  /** k x 3 centroids (L, a, b). */
  centers: number[][];
  /** Total weight per centroid. */
  weights: number[];
  /** Cluster index per point. */
  assign: Int32Array;
}

/**
 * Weighted k-means in OKLab. `lScale` shrinks lightness differences, which makes
 * clusters follow hue/chroma (used for accents). Empty clusters are dropped.
 */
function weightedKMeans(
  pts: Float64Array,
  w: Float64Array,
  k: number,
  seed: number,
  lScale = 1,
  iterations = 14,
): KMeansResult {
  const n = w.length;
  const assign = new Int32Array(n);
  if (n === 0 || k <= 0) return { centers: [], weights: [], assign };
  const rand = mulberry32(seed);
  const ls2 = lScale * lScale;
  const dist2 = (i: number, c: number[]) => {
    const dl = pts[i * 3] - c[0];
    const da = pts[i * 3 + 1] - c[1];
    const db = pts[i * 3 + 2] - c[2];
    return dl * dl * ls2 + da * da + db * db;
  };

  // k-means++ seeding, weight-aware.
  let totalW = 0;
  for (let i = 0; i < n; i++) totalW += w[i];
  const pick = (scores: Float64Array, sum: number): number => {
    let r = rand() * sum;
    for (let i = 0; i < n; i++) {
      r -= scores[i];
      if (r <= 0) return i;
    }
    return n - 1;
  };
  const centers: number[][] = [];
  const first = pick(w, totalW || 1);
  centers.push([pts[first * 3], pts[first * 3 + 1], pts[first * 3 + 2]]);
  const d2 = new Float64Array(n);
  for (let i = 0; i < n; i++) d2[i] = dist2(i, centers[0]);
  const score = new Float64Array(n);
  while (centers.length < k) {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      score[i] = d2[i] * w[i];
      sum += score[i];
    }
    if (sum <= 1e-12) break; // fewer distinct colours than k
    const idx = pick(score, sum);
    const c = [pts[idx * 3], pts[idx * 3 + 1], pts[idx * 3 + 2]];
    centers.push(c);
    for (let i = 0; i < n; i++) d2[i] = Math.min(d2[i], dist2(i, c));
  }

  const kk = centers.length;
  const sums = new Float64Array(kk * 4);
  for (let it = 0; it < iterations; it++) {
    let moved = 0;
    for (let i = 0; i < n; i++) {
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < kk; c++) {
        const d = dist2(i, centers[c]);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      if (assign[i] !== best) moved++;
      assign[i] = best;
    }
    sums.fill(0);
    for (let i = 0; i < n; i++) {
      const c = assign[i];
      const wi = w[i];
      sums[c * 4] += pts[i * 3] * wi;
      sums[c * 4 + 1] += pts[i * 3 + 1] * wi;
      sums[c * 4 + 2] += pts[i * 3 + 2] * wi;
      sums[c * 4 + 3] += wi;
    }
    for (let c = 0; c < kk; c++) {
      const sw = sums[c * 4 + 3];
      if (sw > 0) centers[c] = [sums[c * 4] / sw, sums[c * 4 + 1] / sw, sums[c * 4 + 2] / sw];
    }
    if (it > 0 && moved === 0) break;
  }

  // Final weights and drop empties (re-index assignments).
  const weights = new Array<number>(kk).fill(0);
  for (let i = 0; i < n; i++) weights[assign[i]] += w[i];
  const remap = new Int32Array(kk).fill(-1);
  const outC: number[][] = [];
  const outW: number[] = [];
  for (let c = 0; c < kk; c++) {
    if (weights[c] > 0) {
      remap[c] = outC.length;
      outC.push(centers[c]);
      outW.push(weights[c]);
    }
  }
  for (let i = 0; i < n; i++) assign[i] = remap[assign[i]];
  return { centers: outC, weights: outW, assign };
}

// ---------------------------------------------------------------------------
// Per-pin sampling and analysis
// ---------------------------------------------------------------------------

interface PinPixels {
  w: number;
  h: number;
  n: number;
  lab: Float64Array; // n x 3
  C: Float64Array;
  H: Float64Array;
}

async function samplePin(buffer: Buffer, size: number): Promise<PinPixels | null> {
  try {
    const { data, info } = await sharp(buffer, { failOn: "none" })
      .rotate()
      .flatten({ background: "#ffffff" })
      .toColorspace("srgb")
      .resize({ width: size, height: size, fit: "inside" })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const ch = info.channels;
    const w = info.width;
    const h = info.height;
    const n = w * h;
    if (n < 4 || ch < 3) return null;
    const lab = new Float64Array(n * 3);
    const C = new Float64Array(n);
    const H = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const [L, a, b] = rgbToLab(data[i * ch], data[i * ch + 1], data[i * ch + 2]);
      lab[i * 3] = L;
      lab[i * 3 + 1] = a;
      lab[i * 3 + 2] = b;
      C[i] = Math.hypot(a, b);
      H[i] = hueOf(a, b);
    }
    return { w, h, n, lab, C, H };
  } catch {
    return null;
  }
}

function labDist(lab: Float64Array, i: number, c: Lab | number[]): number {
  return Math.hypot(lab[i * 3] - c[0], lab[i * 3 + 1] - c[1], lab[i * 3 + 2] - c[2]);
}

/**
 * Border-seeded background mask. The dominant colours of the outer ring become
 * references, then a flood fill grows from the border through pixels close to a
 * reference (with a little drift allowance for soft vignettes). Pins with busy
 * borders (full-bleed photos) end up with little or no background.
 */
function backgroundMask(px: PinPixels): Uint8Array {
  const { w, h, n, lab } = px;
  const bg = new Uint8Array(n);
  const ring = Math.max(1, Math.round(Math.min(w, h) * 0.04));
  const border: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < ring || y < ring || x >= w - ring || y >= h - ring) border.push(y * w + x);
    }
  }
  if (border.length === 0) return bg;

  const refs: Lab[] = [];
  let remaining = border;
  const near = 0.06;
  while (refs.length < 3 && remaining.length > 0) {
    const bins = new Map<string, number[]>();
    for (const i of remaining) {
      const key = `${Math.round(lab[i * 3] / 0.06)}:${Math.round(lab[i * 3 + 1] / 0.03)}:${Math.round(lab[i * 3 + 2] / 0.03)}`;
      const arr = bins.get(key);
      if (arr) arr.push(i);
      else bins.set(key, [i]);
    }
    let mode: number[] = [];
    for (const arr of bins.values()) if (arr.length > mode.length) mode = arr;
    let ref = meanLab(lab, mode);
    let members = remaining.filter((i) => labDist(lab, i, ref) < near);
    if (members.length > 0) ref = meanLab(lab, members);
    members = remaining.filter((i) => labDist(lab, i, ref) < near);
    if (members.length / border.length < 0.12) break;
    refs.push(ref);
    const taken = new Set(members);
    remaining = remaining.filter((i) => !taken.has(i));
  }
  if (refs.length === 0) return bg;

  const thr = 0.07;
  const refDist = (i: number) => {
    let d = Infinity;
    for (const r of refs) d = Math.min(d, labDist(lab, i, r));
    return d;
  };
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  for (const i of border) {
    if (!bg[i] && refDist(i) < thr) {
      bg[i] = 1;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const p = queue[head++];
    const x = p % w;
    const y = (p - x) / w;
    const nbs = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1];
    for (const q of nbs) {
      if (q < 0 || bg[q]) continue;
      const dRef = refDist(q);
      const dNb = Math.hypot(
        lab[p * 3] - lab[q * 3],
        lab[p * 3 + 1] - lab[q * 3 + 1],
        lab[p * 3 + 2] - lab[q * 3 + 2],
      );
      if (dRef < thr || (dNb < 0.018 && dRef < 0.14)) {
        bg[q] = 1;
        queue[tail++] = q;
      }
    }
  }
  return bg;
}

function meanLab(lab: Float64Array, idx: number[], weights?: (i: number) => number): Lab {
  let L = 0;
  let a = 0;
  let b = 0;
  let sw = 0;
  for (const i of idx) {
    const wi = weights ? weights(i) : 1;
    L += lab[i * 3] * wi;
    a += lab[i * 3 + 1] * wi;
    b += lab[i * 3 + 2] * wi;
    sw += wi;
  }
  if (sw <= 0) return [0, 0, 0];
  return [L / sw, a / sw, b / sw];
}

interface PinChromaCluster {
  pin: number;
  lab: Lab;
  /** Fraction of the pin's pixels. */
  mass: number;
  /** Subject-weighted mass (background pixels discounted). */
  subjectMass: number;
}

interface GradientCandidate {
  pin: number;
  stops: Array<{ lab: Lab; position: number }>;
  kind: "hue-sweep" | "tonal";
  hueSpan: number;
  score: number;
}

interface PinAnalysis {
  n: number;
  bg: Uint8Array;
  subjectWeight: Float64Array;
  clusters: PinChromaCluster[];
  gradients: GradientCandidate[];
  hueHist: Float64Array; // 12 sectors, chroma-weighted, normalized by pin size
  tempNum: number;
  tempDen: number;
  chromatic: number; // pixels with C >= 0.06
  subjectChroma: number[];
  backgroundChroma: number[];
}

const CHROMA_MIN = 0.05;

function analyzePin(px: PinPixels, pinIndex: number): PinAnalysis {
  const { w, h, n, lab, C, H } = px;
  const bg = backgroundMask(px);

  const subjectWeight = new Float64Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const dx = (x + 0.5) / w - 0.5;
      const dy = (y + 0.5) / h - 0.5;
      const center = Math.exp(-(dx * dx + dy * dy) / (2 * 0.3 * 0.3));
      subjectWeight[i] = bg[i] ? 0.2 : 0.55 + 0.45 * center;
    }
  }

  // Global stats.
  const hueHist = new Float64Array(12);
  let tempNum = 0;
  let tempDen = 0;
  let chromatic = 0;
  const subjectChroma: number[] = [];
  const backgroundChroma: number[] = [];
  for (let i = 0; i < n; i++) {
    const c = C[i];
    if (bg[i]) backgroundChroma.push(c);
    else subjectChroma.push(c);
    if (c >= 0.06) chromatic++;
    if (c >= 0.03) {
      tempNum += c * Math.cos(((H[i] - 50) * Math.PI) / 180);
      tempDen += c;
    }
    if (c >= CHROMA_MIN) hueHist[Math.floor(H[i] / 30) % 12] += (c * (bg[i] ? 0.5 : 1)) / n;
  }

  // Per-pin chromatic clusters (hue-following k-means on chromatic pixels only).
  const chromaIdx: number[] = [];
  for (let i = 0; i < n; i++) if (C[i] >= CHROMA_MIN) chromaIdx.push(i);
  const clusters: PinChromaCluster[] = [];
  if (chromaIdx.length >= Math.max(6, n * 0.004)) {
    const m = chromaIdx.length;
    const pts = new Float64Array(m * 3);
    const wts = new Float64Array(m);
    for (let j = 0; j < m; j++) {
      const i = chromaIdx[j];
      pts[j * 3] = lab[i * 3];
      pts[j * 3 + 1] = lab[i * 3 + 1];
      pts[j * 3 + 2] = lab[i * 3 + 2];
      wts[j] = subjectWeight[i] * Math.max(0.4, Math.min(1.6, C[i] / 0.12));
    }
    const k = Math.min(6, Math.max(1, Math.floor(m / 24)));
    const km = weightedKMeans(pts, wts, k, 0x9e3779b1 ^ (pinIndex * 2654435761), 0.5);
    const counts = new Array<number>(km.centers.length).fill(0);
    const subj = new Array<number>(km.centers.length).fill(0);
    for (let j = 0; j < m; j++) {
      counts[km.assign[j]]++;
      subj[km.assign[j]] += subjectWeight[chromaIdx[j]];
    }
    km.centers.forEach((c, ci) => {
      const mass = counts[ci] / n;
      const chroma = Math.hypot(c[1], c[2]);
      if (mass >= 0.006 && chroma >= CHROMA_MIN) {
        clusters.push({ pin: pinIndex, lab: [c[0], c[1], c[2]], mass, subjectMass: subj[ci] / n });
      }
    });
  }

  const gradients = detectGradients(px, bg, pinIndex);

  return {
    n,
    bg,
    subjectWeight,
    clusters,
    gradients,
    hueHist,
    tempNum,
    tempDen,
    chromatic,
    subjectChroma,
    backgroundChroma,
  };
}

/**
 * Finds smooth colour ramps inside connected chromatic regions of a pin. A region
 * qualifies as a hue sweep when its hues cover >= 40 degrees without internal gaps
 * and neighbouring pixels change hue gently; as a tonal ramp when one hue family
 * spans a wide, gap-free lightness range. Stops are chroma-weighted means of
 * pixels at the 3-18th, 42-58th and 82-97th percentiles of the ordering.
 */
function detectGradients(px: PinPixels, bg: Uint8Array, pinIndex: number): GradientCandidate[] {
  const { w, h, n, lab, C } = px;
  let pool = new Uint8Array(n);
  let poolCount = 0;
  for (let i = 0; i < n; i++) {
    if (C[i] >= CHROMA_MIN && !bg[i]) {
      pool[i] = 1;
      poolCount++;
    }
  }
  if (poolCount < n * 0.06) {
    pool = new Uint8Array(n);
    poolCount = 0;
    for (let i = 0; i < n; i++) {
      if (C[i] >= CHROMA_MIN) {
        pool[i] = 1;
        poolCount++;
      }
    }
  }
  if (poolCount < n * 0.06) return [];

  // Edge-aware connected components of the chromatic pool: neighbours join only
  // when the colour step between them is small, so adjacent flat tiles of
  // different colours stay separate while smooth ramps stay whole.
  const label = new Int32Array(n).fill(-1);
  const comps: number[][] = [];
  const stack: number[] = [];
  for (let s = 0; s < n; s++) {
    if (!pool[s] || label[s] >= 0) continue;
    const comp: number[] = [];
    label[s] = comps.length;
    stack.push(s);
    while (stack.length) {
      const p = stack.pop()!;
      comp.push(p);
      const x = p % w;
      const y = (p - x) / w;
      const nbs = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1];
      for (const q of nbs) {
        if (q >= 0 && pool[q] && label[q] < 0 && labDist(lab, q, [lab[p * 3], lab[p * 3 + 1], lab[p * 3 + 2]]) < 0.09) {
          label[q] = comps.length;
          stack.push(q);
        }
      }
    }
    comps.push(comp);
  }
  comps.sort((a, b) => b.length - a.length);

  const out: GradientCandidate[] = [];
  for (const comp of comps.slice(0, 3)) {
    if (comp.length < n * 0.02) break;
    const cand = rampFromRegion(px, comp, label, pinIndex);
    if (cand) out.push(cand);
  }
  return out;
}

function rampFromRegion(
  px: PinPixels,
  comp: number[],
  label: Int32Array,
  pinIndex: number,
): GradientCandidate | null {
  const { w, n, lab, C, H } = px;
  const compId = label[comp[0]];
  let totalC = 0;
  for (const i of comp) totalC += C[i];
  const meanC = totalC / comp.length;

  // Hue histogram (10 degree bins, chroma weighted) and largest empty arc.
  const bins = new Float64Array(36);
  for (const i of comp) bins[Math.floor(H[i] / 10) % 36] += C[i];
  const emptyThr = totalC * 0.012;
  let bestRunStart = 0;
  let bestRunLen = 0;
  for (let s = 0; s < 36; s++) {
    if (bins[s] > emptyThr || bins[(s + 35) % 36] <= emptyThr) continue; // run must start after a filled bin
    let len = 0;
    while (len < 36 && bins[(s + len) % 36] <= emptyThr) len++;
    if (len > bestRunLen) {
      bestRunLen = len;
      bestRunStart = s;
    }
  }
  const cut = bestRunLen > 0 ? ((bestRunStart + bestRunLen / 2) * 10) % 360 : 0;
  const unwrap = (hue: number) => (hue - cut + 360) % 360;

  const weightedOrder = (key: (i: number) => number) => {
    const ord = comp.map((i) => ({ i, k: key(i), w: C[i] }));
    ord.sort((a, b) => a.k - b.k);
    return ord;
  };
  const percentileOf = (ord: Array<{ k: number; w: number }>, p: number) => {
    const total = ord.reduce((s, o) => s + o.w, 0);
    let acc = 0;
    for (const o of ord) {
      acc += o.w;
      if (acc >= total * p) return o.k;
    }
    return ord[ord.length - 1].k;
  };
  const windowMean = (ord: Array<{ i: number; w: number }>, p0: number, p1: number): Lab => {
    const total = ord.reduce((s, o) => s + o.w, 0);
    let acc = 0;
    const idx: number[] = [];
    for (const o of ord) {
      const before = acc;
      acc += o.w;
      if (acc >= total * p0 && before <= total * p1) idx.push(o.i);
    }
    return meanLab(lab, idx, (i) => C[i]);
  };
  // Fraction of in-region neighbour pairs whose key changes gently.
  const smoothness = (key: (i: number) => number, tol: number) => {
    let pairs = 0;
    let gentle = 0;
    for (const i of comp) {
      const x = i % w;
      const right = x < w - 1 ? i + 1 : -1;
      const down = i + w < n ? i + w : -1;
      for (const q of [right, down]) {
        if (q < 0 || label[q] !== compId) continue;
        pairs++;
        if (Math.abs(key(i) - key(q)) < tol) gentle++;
      }
    }
    return pairs > 0 ? gentle / pairs : 0;
  };
  const maxGap = (ord: Array<{ k: number }>, lo: number, hi: number) => {
    let prev = lo;
    let gap = 0;
    for (const o of ord) {
      if (o.k < lo || o.k > hi) continue;
      gap = Math.max(gap, o.k - prev);
      prev = o.k;
    }
    return Math.max(gap, hi - prev);
  };

  const hueOrd = weightedOrder((i) => unwrap(H[i]));
  const h05 = percentileOf(hueOrd, 0.05);
  const h95 = percentileOf(hueOrd, 0.95);
  const hueSpan = h95 - h05;
  const regionShare = comp.length / n;

  const build = (
    ord: Array<{ i: number; k: number; w: number }>,
    kind: GradientCandidate["kind"],
    smooth: number,
  ): GradientCandidate | null => {
    const a = windowMean(ord, 0.03, 0.18);
    const m = windowMean(ord, 0.42, 0.58);
    const b = windowMean(ord, 0.82, 0.97);
    const ends = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    if (ends < 0.09) return null;
    const mid: Lab = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const bend = Math.hypot(m[0] - mid[0], m[1] - mid[1], m[2] - mid[2]);
    const stops =
      bend < 0.035
        ? [
            { lab: a, position: 0 },
            { lab: b, position: 1 },
          ]
        : [
            { lab: a, position: 0 },
            { lab: m, position: 0.5 },
            { lab: b, position: 1 },
          ];
    const span =
      stops.length === 3
        ? hueDiff(hueOf(a[1], a[2]), hueOf(m[1], m[2])) + hueDiff(hueOf(m[1], m[2]), hueOf(b[1], b[2]))
        : hueDiff(hueOf(a[1], a[2]), hueOf(b[1], b[2]));
    return {
      pin: pinIndex,
      stops,
      kind,
      hueSpan: Math.round(span),
      score: ends * meanC * Math.sqrt(regionShare) * smooth * 100,
    };
  };

  if (hueSpan >= 40 && hueSpan <= 300) {
    const gap = maxGap(hueOrd, h05, h95);
    const smooth = smoothness((i) => unwrap(H[i]), 25);
    if (gap <= 30 && smooth >= 0.8) {
      const cand = build(hueOrd, "hue-sweep", smooth);
      if (cand) return cand;
    }
  }
  if (hueSpan <= 70 && meanC >= 0.07) {
    const lOrd = weightedOrder((i) => lab[i * 3]);
    const l05 = percentileOf(lOrd, 0.05);
    const l95 = percentileOf(lOrd, 0.95);
    if (l95 - l05 >= 0.2 && maxGap(lOrd, l05, l95) <= 0.08) {
      const smooth = smoothness((i) => lab[i * 3], 0.08);
      if (smooth >= 0.8) return build(lOrd, "tonal", smooth);
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Board-level consensus
// ---------------------------------------------------------------------------

interface AccentGroup {
  sumL: number;
  sumA: number;
  sumB: number;
  sumW: number;
  mass: number;
  subjectMass: number;
  pins: Set<number>;
}

function groupLab(g: AccentGroup): Lab {
  return [g.sumL / g.sumW, g.sumA / g.sumW, g.sumB / g.sumW];
}

function sameFamily(a: Lab, b: Lab, hueTol: number, lTol: number): boolean {
  const ca = Math.hypot(a[1], a[2]);
  const cb = Math.hypot(b[1], b[2]);
  if (Math.abs(a[0] - b[0]) > lTol) return false;
  if (Math.abs(ca - cb) > 0.12) return false;
  return hueDiff(hueOf(a[1], a[2]), hueOf(b[1], b[2])) <= hueTol;
}

function buildAccents(pins: PinAnalysis[], maxAccents: number): AccentSwatch[] {
  const N = pins.length;
  const all = pins.flatMap((p) => p.clusters);
  // Strongest observations seed the groups.
  all.sort((a, b) => b.subjectMass * Math.hypot(b.lab[1], b.lab[2]) - a.subjectMass * Math.hypot(a.lab[1], a.lab[2]));
  let groups: AccentGroup[] = [];
  for (const c of all) {
    const chroma = Math.hypot(c.lab[1], c.lab[2]);
    const wt = c.subjectMass * chroma;
    let best: AccentGroup | undefined;
    let bestD = Infinity;
    for (const g of groups) {
      const gl = groupLab(g);
      if (!sameFamily(gl, c.lab, 22, 0.24)) continue;
      const d = hueDiff(hueOf(gl[1], gl[2]), hueOf(c.lab[1], c.lab[2])) / 22 + Math.abs(gl[0] - c.lab[0]) / 0.24;
      if (d < bestD) {
        bestD = d;
        best = g;
      }
    }
    if (!best) {
      best = { sumL: 0, sumA: 0, sumB: 0, sumW: 0, mass: 0, subjectMass: 0, pins: new Set() };
      groups.push(best);
    }
    best.sumL += c.lab[0] * wt;
    best.sumA += c.lab[1] * wt;
    best.sumB += c.lab[2] * wt;
    best.sumW += wt;
    best.mass += c.mass;
    best.subjectMass += c.subjectMass;
    best.pins.add(c.pin);
  }
  // Second pass: merge groups whose centroids drifted together.
  groups.sort((a, b) => b.sumW - a.sumW);
  const merged: AccentGroup[] = [];
  for (const g of groups) {
    const target = merged.find((m) => sameFamily(groupLab(m), groupLab(g), 14, 0.16));
    if (target) {
      target.sumL += g.sumL;
      target.sumA += g.sumA;
      target.sumB += g.sumB;
      target.sumW += g.sumW;
      target.mass += g.mass;
      target.subjectMass += g.subjectMass;
      g.pins.forEach((p) => target.pins.add(p));
    } else merged.push(g);
  }
  groups = merged;

  const minPins = N >= 4 ? 2 : 1;
  const scored = groups
    .filter((g) => g.sumW > 0)
    .map((g) => {
      const labv = groupLab(g);
      const color = toColor(labv[0], labv[1], labv[2]);
      const chroma = color.oklch.c;
      const coverage = g.pins.size / N;
      const share = g.mass / N;
      const subjectness = Math.max(0, Math.min(1, (g.subjectMass / Math.max(g.mass, 1e-9) - 0.2) / 0.8));
      const vivid = Math.min(1.4, Math.max(0, (chroma - 0.04) / 0.14));
      // Very dark or near-white tints read as tinted neutrals, not accents.
      const L = color.oklch.l;
      const tone = Math.min(1, Math.max(0, (L - 0.2) / 0.2)) * Math.min(1, Math.max(0, (0.98 - L) / 0.1));
      const score =
        vivid * tone * coverage ** 0.7 * (0.3 + 0.7 * subjectness) * Math.sqrt(Math.min(1, share / 0.03));
      return { g, color, chroma, coverage, share, subjectness, score };
    })
    .filter((s) => s.chroma >= 0.085 && s.g.pins.size >= minPins && s.share >= 0.003)
    .sort((a, b) => b.score - a.score);

  // Hue-separated selection: a wide pass first, then a tighter one to fill.
  const chosen: typeof scored = [];
  for (const minHue of [32, 18]) {
    for (const s of scored) {
      if (chosen.length >= maxAccents) break;
      if (chosen.includes(s)) continue;
      const clash = chosen.some(
        (c) =>
          hueDiff(c.color.oklch.h, s.color.oklch.h) < minHue &&
          Math.abs(c.color.oklch.l - s.color.oklch.l) < 0.25,
      );
      if (!clash) chosen.push(s);
    }
  }
  chosen.sort((a, b) => b.score - a.score);
  const top = chosen[0]?.score || 1;
  return chosen.map((s) => ({
    ...s.color,
    share: round(s.share, 4),
    pinCoverage: round(s.coverage, 3),
    pinCount: s.g.pins.size,
    subjectness: round(s.subjectness, 3),
    hueFamily: hueFamilyOf(s.color.oklch),
    score: round(s.score / top, 3),
  }));
}

function buildNeutrals(
  pixels: PinPixels[],
  pins: PinAnalysis[],
): NeutralSwatch[] {
  const N = pins.length;
  // Pool with a deterministic stride so the pool stays <= ~24k points.
  const totalPx = pixels.reduce((s, p) => s + p.n, 0);
  const stride = Math.max(1, Math.ceil(totalPx / 24000));
  const ptsArr: number[] = [];
  const wArr: number[] = [];
  const pinOf: number[] = [];
  const bgOf: number[] = [];
  pixels.forEach((px, p) => {
    const wt = stride / px.n;
    for (let i = 0; i < px.n; i += stride) {
      ptsArr.push(px.lab[i * 3], px.lab[i * 3 + 1], px.lab[i * 3 + 2]);
      wArr.push(wt);
      pinOf.push(p);
      bgOf.push(pins[p].bg[i]);
    }
  });
  const pts = Float64Array.from(ptsArr);
  const wts = Float64Array.from(wArr);
  const km = weightedKMeans(pts, wts, 10, 0x51f15e, 1);

  type Cl = { lab: Lab; share: number; bgW: number; perPin: Float64Array };
  let cls: Cl[] = km.centers.map((c) => ({ lab: [c[0], c[1], c[2]], share: 0, bgW: 0, perPin: new Float64Array(N) }));
  for (let j = 0; j < wts.length; j++) {
    const c = cls[km.assign[j]];
    c.share += wts[j] / N;
    if (bgOf[j]) c.bgW += wts[j] / N;
    c.perPin[pinOf[j]] += wts[j];
  }
  // Merge near-duplicates so a single ground is not split into several shades.
  cls.sort((a, b) => b.share - a.share);
  const merged: Cl[] = [];
  for (const c of cls) {
    const t = merged.find((m) => Math.hypot(m.lab[0] - c.lab[0], m.lab[1] - c.lab[1], m.lab[2] - c.lab[2]) < 0.045);
    if (t) {
      const tot = t.share + c.share;
      t.lab = [
        (t.lab[0] * t.share + c.lab[0] * c.share) / tot,
        (t.lab[1] * t.share + c.lab[1] * c.share) / tot,
        (t.lab[2] * t.share + c.lab[2] * c.share) / tot,
      ];
      t.share = tot;
      t.bgW += c.bgW;
      for (let p = 0; p < N; p++) t.perPin[p] += c.perPin[p];
    } else merged.push({ ...c, perPin: Float64Array.from(c.perPin) });
  }
  cls = merged.filter((c) => c.share > 0);
  if (cls.length === 0) return [];

  const chromaOf = (c: Cl) => Math.hypot(c.lab[1], c.lab[2]);
  const groundScore = (c: Cl) => (c.bgW + 0.35 * c.share) * (chromaOf(c) < 0.06 ? 1 : 0.6);
  // Pick the ground's lightness band first (dark / mid / light), summing every
  // cluster in the band, so a near-black ground split across several shades
  // still beats a single large white cluster. Then pick the best cluster in it.
  const band = (c: Cl) => (c.lab[0] < 0.4 ? 0 : c.lab[0] > 0.75 ? 2 : 1);
  const bandScore = [0, 0, 0];
  for (const c of cls) bandScore[band(c)] += groundScore(c);
  const groundBand = bandScore.indexOf(Math.max(...bandScore));
  const ground = cls
    .filter((c) => band(c) === groundBand)
    .sort((a, b) => groundScore(b) - groundScore(a))[0];
  const gl = ground.lab[0];

  const rest = cls.filter((c) => c !== ground && c.share >= 0.01);
  const ink = [...rest].sort(
    (a, b) =>
      Math.abs(b.lab[0] - gl) * (chromaOf(b) < 0.08 ? 1 : 0.6) + Math.min(0.05, b.share) -
      (Math.abs(a.lab[0] - gl) * (chromaOf(a) < 0.08 ? 1 : 0.6) + Math.min(0.05, a.share)),
  )[0];
  const surface = rest
    .filter((c) => c !== ink && Math.abs(c.lab[0] - gl) <= 0.15 && chromaOf(c) < 0.08 && c.share >= 0.02)
    .sort((a, b) => b.share - a.share)[0];
  const muted = rest
    .filter((c) => c !== ink && c !== surface && chromaOf(c) < 0.08 && c.share >= 0.03)
    .sort((a, b) => b.share - a.share)
    .slice(0, 2);

  const toSwatch = (c: Cl, role: NeutralSwatch["role"]): NeutralSwatch => {
    let covered = 0;
    for (let p = 0; p < N; p++) if (c.perPin[p] >= 0.02) covered++;
    return {
      ...toColor(c.lab[0], c.lab[1], c.lab[2]),
      role,
      share: round(c.share, 4),
      backgroundShare: round(c.share > 0 ? c.bgW / c.share : 0, 3),
      pinCoverage: round(covered / N, 3),
    };
  };
  const out: NeutralSwatch[] = [toSwatch(ground, "ground")];
  if (surface) out.push(toSwatch(surface, "surface"));
  if (ink) out.push(toSwatch(ink, "ink"));
  for (const m of muted) out.push(toSwatch(m, "muted"));
  return out;
}

function buildGradients(pins: PinAnalysis[], maxGradients: number): GradientSample[] {
  const cands = pins.flatMap((p) => p.gradients).sort((a, b) => b.score - a.score);
  const similar = (x: GradientCandidate, y: GradientCandidate) => {
    const xa = x.stops[0].lab;
    const xb = x.stops[x.stops.length - 1].lab;
    const ya = y.stops[0].lab;
    const yb = y.stops[y.stops.length - 1].lab;
    const d = (p: Lab, q: Lab) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    return Math.max(d(xa, ya), d(xb, yb)) < 0.1 || Math.max(d(xa, yb), d(xb, ya)) < 0.1;
  };
  const reps: Array<{ cand: GradientCandidate; pins: Set<number> }> = [];
  for (const c of cands) {
    const rep = reps.find((r) => similar(r.cand, c));
    if (rep) rep.pins.add(c.pin);
    else reps.push({ cand: c, pins: new Set([c.pin]) });
  }
  const ranked = reps
    .map((r) => ({ ...r, total: r.cand.score * (1 + 0.5 * (r.pins.size - 1)) }))
    .sort((a, b) => b.total - a.total);
  const picked = ranked.slice(0, maxGradients);
  // Keep at least one hue sweep when the board has any: tonal ramps tend to
  // outscore them, but sweeps carry the multi-hue character designers notice.
  const bestSweep = ranked.find(
    (r) => r.cand.kind === "hue-sweep" && Math.max(...r.cand.stops.map((st) => Math.hypot(st.lab[1], st.lab[2]))) >= 0.1,
  );
  if (maxGradients > 0 && bestSweep && !picked.includes(bestSweep)) picked[picked.length - 1] = bestSweep;
  return picked
    .map((r) => ({
      stops: r.cand.stops.map((s) => ({ ...toColor(s.lab[0], s.lab[1], s.lab[2]), position: s.position })),
      kind: r.cand.kind,
      hueSpan: r.cand.hueSpan,
      pinIndex: r.cand.pin,
      recurrence: r.pins.size,
      score: round(r.total, 3),
    }));
}

const FAMILY_SECTORS: HueFamily[] = [
  // 30-degree OKLCH hue sectors starting at 0deg, named by their dominant family.
  "pink", // 0-30
  "red", // 30-60 (red/orange boundary sits near 45)
  "orange", // 60-90
  "yellow", // 90-120
  "lime", // 120-150
  "green", // 150-180
  "cyan", // 180-210
  "azure", // 210-240
  "blue", // 240-270
  "violet", // 270-300
  "magenta", // 300-330
  "pink", // 330-360
];

function classifyHarmony(
  accents: AccentSwatch[],
  sweepPins: number,
  pinCount: number,
  chromaticShare: number,
): HarmonyLabel {
  if (accents.length === 0) return "neutral";
  const accentArea = accents.reduce((s, a) => s + a.share, 0);
  if (accents.length <= 2 && chromaticShare < 0.1 && accentArea < 0.05) return "neutral-with-pop";
  if (accents.length === 1) return "monochrome";

  const hues = accents.map((a) => a.oklch.h).sort((a, b) => a - b);
  const gaps = hues.map((h, i) => (i === hues.length - 1 ? hues[0] + 360 - h : hues[i + 1] - h));
  const largestGap = Math.max(...gaps);
  const span = 360 - largestGap;
  if (span <= 35) return "monochrome";
  if (span <= 90) return "analogous";

  // Split accents into hue groups at gaps >= 45 degrees.
  const start = gaps.indexOf(largestGap) + 1;
  const ordered = hues.map((_, i) => hues[(start + i) % hues.length]);
  const groups: number[][] = [[ordered[0]]];
  for (let i = 1; i < ordered.length; i++) {
    const d = (ordered[i] - ordered[i - 1] + 360) % 360;
    if (d >= 45) groups.push([ordered[i]]);
    else groups[groups.length - 1].push(ordered[i]);
  }
  const centers = groups.map((g) => {
    const x = g.reduce((s, h) => s + Math.cos((h * Math.PI) / 180), 0);
    const y = g.reduce((s, h) => s + Math.sin((h * Math.PI) / 180), 0);
    return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  });

  // Iridescent: a wide hue spread across the board AND hues that shift within
  // single objects (smooth hue-sweep ramps observed in several pins).
  const iridescent = sweepPins >= 2 && sweepPins / pinCount >= 0.1;
  if (groups.length >= 4 || span >= 240) return iridescent ? "iridescent" : "rainbow";
  if (groups.length === 3) {
    const pair = [hueDiff(centers[0], centers[1]), hueDiff(centers[1], centers[2]), hueDiff(centers[0], centers[2])];
    if (Math.min(...pair) >= 80) return iridescent ? "iridescent" : "triadic";
    return iridescent ? "iridescent" : "mixed";
  }
  if (groups.length === 2 && hueDiff(centers[0], centers[1]) >= 120) return "complementary";
  return span <= 120 ? "analogous" : "mixed";
}

function buildLegacyPalette(
  neutrals: NeutralSwatch[],
  accents: AccentSwatch[],
  maxSwatches: number,
): PaletteSwatch[] {
  const pct = (s: number) => Math.max(1, Math.round(s * 100));
  const out: PaletteSwatch[] = [];
  const push = (c: PaletteColor, share: number, roleHint: PaletteSwatch["roleHint"]) => {
    if (out.length >= maxSwatches) return;
    if (out.some((o) => o.hex === c.hex)) return;
    out.push({ hex: c.hex, oklch: c.oklch, share: pct(share), roleHint });
  };
  const byRole = (r: NeutralSwatch["role"]) => neutrals.filter((n) => n.role === r);
  for (const n of byRole("ground")) push(n, n.share, "ground");
  for (const n of byRole("surface")) push(n, n.share, "surface");
  for (const n of byRole("ink")) push(n, n.share, "ink");
  const muted = byRole("muted");
  // Keep one muted mid-tone unless the board has a full set of accents to show.
  const reserve = accents.length >= 5 ? 0 : Math.min(1, muted.length);
  const accentRoom = Math.max(0, maxSwatches - out.length - reserve);
  for (const a of accents.slice(0, accentRoom)) push(a, a.share, "accent");
  for (const m of muted) push(m, m.share, "muted");
  return out;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = Float64Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))];
}

function round(v: number, digits: number): number {
  return Number.isFinite(v) ? Number(v.toFixed(digits)) : 0;
}

export function emptyPaletteExtraction(): PaletteExtraction {
  return {
    sampledPins: 0,
    neutrals: [],
    accents: [],
    gradients: [],
    hueDiversity: 0,
    hueFamilies: [],
    chromaProfile: {
      subjectMedian: 0,
      subjectP90: 0,
      backgroundMedian: 0,
      backgroundP90: 0,
      chromaticShare: 0,
      subjectShare: 0,
    },
    temperatureBias: 0,
    temperature: "neutral",
    harmony: "neutral",
    palette: [],
  };
}

/**
 * Extracts a board palette from pin image buffers. Unreadable buffers are
 * skipped; an empty or fully unreadable input yields `emptyPaletteExtraction()`.
 */
export async function extractPalette(
  buffers: Buffer[],
  options: ExtractPaletteOptions = {},
): Promise<PaletteExtraction> {
  try {
    const size = Math.max(16, Math.min(128, Math.round(options.sampleSize ?? 64)));
    const maxAccents = Math.max(0, options.maxAccents ?? 5);
    const maxGradients = Math.max(0, options.maxGradients ?? 3);
    const maxSwatches = Math.max(1, options.maxSwatches ?? 8);

    const sampled = await Promise.all((buffers ?? []).map((b) => samplePin(b, size)));
    const pixels = sampled.filter((p): p is PinPixels => p !== null);
    if (pixels.length === 0) return emptyPaletteExtraction();

    const pins = pixels.map((px, i) => analyzePin(px, i));
    const N = pins.length;

    const neutrals = buildNeutrals(pixels, pins);
    const accents = buildAccents(pins, maxAccents);
    const gradients = buildGradients(pins, maxGradients);

    // Hue diversity: entropy over 12 sectors (each pin counts equally), damped
    // when the board has little chromatic content so noise cannot look diverse.
    const hist = new Float64Array(12);
    for (const p of pins) for (let s = 0; s < 12; s++) hist[s] += p.hueHist[s];
    const histSum = hist.reduce((s, v) => s + v, 0);
    let entropy = 0;
    if (histSum > 0) {
      for (const v of hist) {
        if (v > 0) {
          const q = v / histSum;
          entropy -= q * Math.log(q);
        }
      }
    }
    // Perplexity (effective number of occupied sectors) mapped to 0..1: one hue
    // family -> 0, all twelve equally -> 1. Spreads boards more evenly than raw
    // normalized entropy, which saturates quickly.
    const effective = histSum > 0 ? (Math.exp(entropy) - 1) / 11 : 0;
    const chromaticShare = pins.reduce((s, p) => s + p.chromatic / p.n, 0) / N;
    const confidence = Math.min(1, chromaticShare / 0.15);
    const hueDiversity = round(effective * confidence, 3);

    const familyMass = new Map<HueFamily, number>();
    hist.forEach((v, s) => familyMass.set(FAMILY_SECTORS[s], (familyMass.get(FAMILY_SECTORS[s]) ?? 0) + v));
    const hueFamilies = [...familyMass.entries()]
      .filter(([, v]) => v > 0 && histSum > 0)
      .map(([family, v]) => ({ family, weight: round(v / histSum, 3) }))
      .filter((f) => f.weight >= 0.01)
      .sort((a, b) => b.weight - a.weight);

    const subjectChroma = pins.flatMap((p) => p.subjectChroma);
    const backgroundChroma = pins.flatMap((p) => p.backgroundChroma);
    const subjectShare = pins.reduce((s, p) => s + p.subjectChroma.length / p.n, 0) / N;
    const chromaProfile: ChromaProfile = {
      subjectMedian: round(percentile(subjectChroma, 0.5), 3),
      subjectP90: round(percentile(subjectChroma, 0.9), 3),
      backgroundMedian: round(percentile(backgroundChroma, 0.5), 3),
      backgroundP90: round(percentile(backgroundChroma, 0.9), 3),
      chromaticShare: round(chromaticShare, 3),
      subjectShare: round(subjectShare, 3),
    };

    const tNum = pins.reduce((s, p) => s + p.tempNum / p.n, 0);
    const tDen = pins.reduce((s, p) => s + p.tempDen / p.n, 0);
    const temperatureBias = round(tDen > 0 ? tNum / tDen : 0, 3);
    const temperature = temperatureBias > 0.2 ? "warm" : temperatureBias < -0.2 ? "cool" : "neutral";

    const sweepPins = new Set(
      pins
        .flatMap((p) => p.gradients)
        .filter(
          (g) =>
            g.kind === "hue-sweep" &&
            g.hueSpan >= 30 &&
            Math.max(...g.stops.map((s) => Math.hypot(s.lab[1], s.lab[2]))) >= 0.1,
        )
        .map((g) => g.pin),
    ).size;
    const harmony = classifyHarmony(accents, sweepPins, N, chromaticShare);
    const palette = buildLegacyPalette(neutrals, accents, maxSwatches);

    return {
      sampledPins: N,
      neutrals,
      accents,
      gradients,
      hueDiversity,
      hueFamilies,
      chromaProfile,
      temperatureBias,
      temperature,
      harmony,
      palette,
    };
  } catch {
    return emptyPaletteExtraction();
  }
}
