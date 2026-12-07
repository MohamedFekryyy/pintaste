import type { OklchColor } from "../types.js";

/**
 * OKLCH helpers used by the synthesizer. Contrast fixes move lightness only, so
 * hue and chroma survive instead of being greyed out by mixing toward black or
 * white.
 */

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean.slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [128, 128, 128];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return "#" + [c(r), c(g), c(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

const toLinear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

export function hexToOklch(hex: string): OklchColor {
  const [r, g, b] = hexToRgb(hex).map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(A, B);
  let H = (Math.atan2(B, A) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { l: L, c: C, h: C < 0.004 ? 0 : H };
}

function oklchToLinear({ l, c, h }: OklchColor): [number, number, number] {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

/** OKLCH to hex, reducing chroma until the colour fits the sRGB gamut. */
export function oklchToHex(color: OklchColor): string {
  let c = Math.max(0, color.c);
  const l = Math.max(0, Math.min(1, color.l));
  for (let i = 0; i < 24; i++) {
    const lin = oklchToLinear({ l, c, h: color.h });
    if (lin.every((v) => v >= -0.0005 && v <= 1.0005)) {
      return rgbToHex(fromLinear(Math.max(0, lin[0])), fromLinear(Math.max(0, lin[1])), fromLinear(Math.max(0, lin[2])));
    }
    c *= 0.88;
  }
  const lin = oklchToLinear({ l, c: 0, h: color.h });
  return rgbToHex(fromLinear(lin[0]), fromLinear(lin[1]), fromLinear(lin[2]));
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(hexA: string, hexB: string): number {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * Moves `hex` along OKLCH lightness (away from `against`) until it reaches
 * `target` contrast. Hue is kept; chroma only shrinks if the gamut demands it.
 */
export function ensureContrast(hex: string, against: string, target: number): string {
  if (contrastRatio(hex, against) >= target) return hex;
  const base = hexToOklch(hex);
  const bg = hexToOklch(against);
  const directions = bg.l > 0.5 ? [-1, 1] : [1, -1];
  for (const dir of directions) {
    for (let step = 1; step <= 50; step++) {
      const l = base.l + dir * step * 0.02;
      if (l < 0 || l > 1) break;
      const candidate = oklchToHex({ l, c: base.c, h: base.h });
      if (contrastRatio(candidate, against) >= target) return candidate;
    }
  }
  return bg.l > 0.5 ? "#0f1010" : "#f5f5f3";
}

/** Same hue and chroma at a new lightness. */
export function withLightness(hex: string, l: number, chromaScale = 1): string {
  const o = hexToOklch(hex);
  return oklchToHex({ l, c: o.c * chromaScale, h: o.h });
}

export function mixHex(hexA: string, hexB: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

export function alpha(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${Number(a.toFixed(3))})`;
}
