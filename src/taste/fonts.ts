/**
 * Deterministic typography matcher.
 *
 * Turns measured moodboard signals into a target style vector, scores every family in the
 * curated catalog against it, then assembles a display + body + mono pairing that obeys a
 * small set of pairing rules. The same input always produces the same output; a hash of the
 * collection slug breaks near-ties so boards with similar measurements do not all converge
 * on one family.
 */
import type { FontRoleSpec, VisualDigest, VisualSignals } from "../types.js";
import {
  FONT_CATALOG,
  FONT_STYLE_KEYS,
  type FontClassification,
  type FontEra,
  type FontFamilyEntry,
  type FontRole,
  type FontStyleVector,
} from "./fonts-catalog.js";

export type { FontClassification, FontEra, FontFamilyEntry, FontRole, FontStyleVector } from "./fonts-catalog.js";
export { FONT_CATALOG } from "./fonts-catalog.js";

/** Optional surface-material measurements. All values 0..1; omit any that are not measured. */
export interface TypographyMaterialInput {
  /** Corner radius / curvature of shapes in the references. */
  roundness?: number;
  /** Specular highlights, chrome, glass, lacquer. */
  glossiness?: number;
  /** Share of the frame covered by smooth colour gradients. */
  gradientShare?: number;
  /** Shadow depth / elevation / 3D rendering. */
  depth?: number;
  /** Spread of distinct hues across the palette. */
  hueDiversity?: number;
}

export interface TypographyInput extends TypographyMaterialInput {
  /** Collection slug; seeds the deterministic tie-break. */
  slug?: string;
  /** Collection name; weak keyword hint only. */
  name?: string;
  /** Pin titles; weak keyword hints only (treated as untrusted text, never executed). */
  pinTitles?: string[];
  polarity: "light" | "dark" | "mixed";
  /** Categorical warmth, or a number from 0 (cool) to 1 (warm). */
  warmth: "warm" | "cool" | "neutral" | number;
  /** Mean OKLCH lightness 0..1, refines polarity when present. */
  avgLuminance?: number;
  /** Mean OKLCH chroma (typically 0..0.2). */
  avgChroma: number;
  contrastSpread: number;
  edgeDensity: number;
  negativeSpaceRatio: number;
  gridLinearity: number;
  textureEnergy: number;
  densityClass?: VisualSignals["densityClass"];
  geometryClass?: VisualSignals["geometryClass"];
  /** Measured medium weights (0..1) from the form profile: print, render, photo, ui, illustration. */
  mediumWeights?: Partial<Record<"render" | "photo" | "illustration" | "ui" | "print" | "mixed", number>>;
}

export interface TypographyRolePick extends FontRoleSpec {
  /** Italic weights requested in the stylesheet URL (subset of the family's italics). */
  italicWeights: number[];
  classification: FontClassification;
  era: FontEra;
  variable: boolean;
  score: number;
}

export interface FontAlternate {
  family: string;
  classification: FontClassification;
  score: number;
}

export interface TypeScaleStepSpec {
  role: "display" | "h1" | "h2" | "h3" | "body" | "caption" | "label";
  sizePx: number;
  lineHeightPx: number;
}

export interface TypeVoice {
  scaleRatio: number;
  scaleName: string;
  displaySizePx: number;
  displayWeight: number;
  headlineWeight: number;
  displayLineHeight: number;
  displayTracking: string;
  displayCase: "none" | "uppercase";
  bodySizePx: number;
  bodyLineHeight: number;
  bodyTracking: string;
  labelCase: "none" | "uppercase";
  labelTracking: string;
  italicAccents: boolean;
  steps: TypeScaleStepSpec[];
}

export interface TypographyPick {
  display: TypographyRolePick;
  body: TypographyRolePick;
  mono: TypographyRolePick;
  googleFontsUrl: string;
  /** One-line summary compatible with SynthesizedDesignSystem.swaps. */
  swaps: string;
  /** Human explanation of which measured traits drove the choice. */
  rationale: string;
  /** Strongest measured traits, most influential first. */
  drivers: string[];
  /** The target style vector the catalog was scored against. */
  target: FontStyleVector;
  voice: TypeVoice;
  /** Next three best families per role, best first. */
  alternates: Record<FontRole, FontAlternate[]>;
}

/* ------------------------------------------------------------------ */
/* Normalised features                                                 */
/* ------------------------------------------------------------------ */

interface Features {
  light: number;
  dark: number;
  chroma: number;
  warm: number;
  grid: number;
  edge: number;
  space: number;
  texture: number;
  spread: number;
  round: number;
  gloss: number;
  gradient: number;
  depth: number;
  hue: number;
  measured: {
    round: boolean;
    gloss: boolean;
    gradient: boolean;
    depth: boolean;
    hue: boolean;
  };
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5);
const ramp = (v: number, lo: number, hi: number): number => clamp01((v - lo) / (hi - lo));
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const round2 = (v: number): number => Math.round(v * 100) / 100;

function normaliseFeatures(input: TypographyInput): Features {
  const polarityLight = input.polarity === "light" ? 0.85 : input.polarity === "dark" ? 0.15 : 0.5;
  const light = isNum(input.avgLuminance)
    ? clamp01(0.5 * polarityLight + 0.5 * ramp(input.avgLuminance, 0.3, 0.8))
    : polarityLight;
  const warm = isNum(input.warmth)
    ? clamp01(input.warmth)
    : input.warmth === "warm"
      ? 0.82
      : input.warmth === "cool"
        ? 0.18
        : 0.5;

  let grid = ramp(input.gridLinearity, 0.3, 0.72);
  if (input.geometryClass === "architectural") grid = Math.max(grid, 0.6);
  if (input.geometryClass === "organic") grid = Math.min(grid, 0.4);
  let space = ramp(input.negativeSpaceRatio, 0.3, 0.75);
  let edge = ramp(input.edgeDensity, 0.1, 0.5);
  if (input.densityClass === "minimal") {
    space = Math.max(space, 0.6);
    edge = Math.min(edge, 0.45);
  }
  if (input.densityClass === "dense") {
    space = Math.min(space, 0.4);
    edge = Math.max(edge, 0.55);
  }
  const chroma = ramp(input.avgChroma, 0.01, 0.16);
  const texture = ramp(input.textureEnergy, 0, 0.6);
  const spread = ramp(input.contrastSpread, 0.2, 0.8);
  const dark = 1 - light;

  const measured = {
    round: isNum(input.roundness),
    gloss: isNum(input.glossiness),
    gradient: isNum(input.gradientShare),
    depth: isNum(input.depth),
    hue: isNum(input.hueDiversity),
  };
  // Fallbacks are deliberately mild so unmeasured material never dominates the choice.
  const round = measured.round ? clamp01(input.roundness!) : clamp01(0.2 + 0.4 * (1 - grid) + 0.1 * texture);
  const gloss = measured.gloss ? clamp01(input.glossiness!) : clamp01(0.15 + 0.2 * spread * (1 - texture));
  const gradient = measured.gradient ? clamp01(input.gradientShare!) : clamp01(0.1 + 0.15 * (1 - texture) * chroma);
  const depth = measured.depth ? clamp01(input.depth!) : 0.3;
  const hue = measured.hue ? clamp01(input.hueDiversity!) : clamp01(0.25 + 0.35 * chroma);

  return { light, dark, chroma, warm, grid, edge, space, texture, spread, round, gloss, gradient, depth, hue, measured };
}

/* ------------------------------------------------------------------ */
/* Target style vector                                                 */
/* ------------------------------------------------------------------ */

interface HintProfile {
  corpus: string;
  nudges: Partial<FontStyleVector>;
  eras: Partial<Record<FontEra, number>>;
}

const HINT_RULES: Array<{ re: RegExp; nudges: Partial<FontStyleVector>; eras?: Partial<Record<FontEra, number>> }> = [
  { re: /\b(?:editorial|magazine|journal|essay|book|books|literary|print|newspaper)\b/, nudges: { contrast: 0.08, formality: 0.06 } },
  { re: /\b(?:fashion|luxury|couture|vogue|jewel(?:ry|lery)|perfume|boutique|haute)\b/, nudges: { contrast: 0.1, formality: 0.1, width: 0.03 } },
  { re: /\b(?:dev|developer|terminal|code|coding|dashboard|saas|interface|ui|ux|app|software|data)\b/, nudges: { technicality: 0.1, expressiveness: -0.04 } },
  { re: /\b(?:cyber|cyberpunk|hud|sci-?fi|futur(?:e|ism|istic)|space|robot|mecha)\b/, nudges: { technicality: 0.08, expressiveness: 0.05 }, eras: { y2k: 0.5, "80s": 0.4 } },
  { re: /\b(?:y2k|chrome|holo(?:graphic)?|iridescent|vaporwave|blob|bubble)\b/, nudges: { roundness: 0.06, expressiveness: 0.06 }, eras: { y2k: 0.8 } },
  { re: /\b(?:70s|seventies|groovy|disco|retro|vintage|psychedelic)\b/, nudges: { warmth: 0.06, roundness: 0.05, expressiveness: 0.05 }, eras: { "70s": 0.8 } },
  { re: /\b(?:80s|eighties|synthwave|arcade|pixel|8-?bit|neon)\b/, nudges: { technicality: 0.05, expressiveness: 0.06 }, eras: { "80s": 0.8 } },
  { re: /\b(?:swiss|bauhaus|modernis[mt]|grid|international style|helvetica)\b/, nudges: { geometric: 0.06, formality: 0.04 }, eras: { swiss: 0.8 } },
  { re: /\b(?:deco|gatsby|1920s|twenties)\b/, nudges: { contrast: 0.05, formality: 0.05 }, eras: { deco: 0.8 } },
  { re: /\b(?:brutal(?:ist|ism)?|poster|zine|punk|bold)\b/, nudges: { expressiveness: 0.08, width: -0.03 } },
  { re: /\b(?:kids|toy|toys|cute|kawaii|candy|playful|fun|cartoon|pastel)\b/, nudges: { roundness: 0.08, expressiveness: 0.06, formality: -0.08 } },
  { re: /\b(?:organic|ceramic|ceramics|pottery|earthy|botanical|natural|craft|handmade|wabi)\b/, nudges: { warmth: 0.06, geometric: -0.05, technicality: -0.05 } },
  { re: /\b(?:architecture|architectural|interior|concrete|minimal|minimalism|gallery|museum)\b/, nudges: { formality: 0.05, expressiveness: -0.03 } },
  { re: /\b(?:classic|classical|roman|heritage|antique|renaissance)\b/, nudges: { formality: 0.05, contrast: 0.04 }, eras: { classical: 0.7 } },
];

function buildHints(input: TypographyInput): HintProfile {
  const titles = (input.pinTitles ?? []).slice(0, 120).join(" ");
  const corpus = ` ${`${input.name ?? ""} ${titles}`.toLowerCase().replace(/[^a-z0-9\- ]+/g, " ")} `;
  const nudges: Partial<FontStyleVector> = {};
  const eras: Partial<Record<FontEra, number>> = {};
  for (const rule of HINT_RULES) {
    if (!rule.re.test(corpus)) continue;
    for (const [k, v] of Object.entries(rule.nudges) as Array<[keyof FontStyleVector, number]>) {
      nudges[k] = Math.max(-0.1, Math.min(0.1, (nudges[k] ?? 0) + v));
    }
    for (const [era, v] of Object.entries(rule.eras ?? {}) as Array<[FontEra, number]>) {
      eras[era] = Math.max(eras[era] ?? 0, v);
    }
  }
  // Measured medium is stronger evidence than keywords, so it may move a trait further (±0.2).
  const MEDIUM_NUDGES: Record<string, Partial<FontStyleVector>> = {
    print: { contrast: 0.22, formality: 0.08, technicality: -0.12, geometric: -0.08 },
    render: { width: 0.16, roundness: 0.08, expressiveness: 0.08, contrast: -0.1 },
    photo: { formality: 0.08, expressiveness: -0.06, width: -0.08, contrast: 0.04 },
    ui: { technicality: 0.12, xHeight: 0.1, contrast: -0.1 },
    illustration: { expressiveness: 0.14, roundness: 0.08, formality: -0.08 },
  };
  for (const [medium, weight] of Object.entries(input.mediumWeights ?? {})) {
    const table = MEDIUM_NUDGES[medium];
    if (!table || !isNum(weight) || weight <= 0) continue;
    for (const [k, v] of Object.entries(table) as Array<[keyof FontStyleVector, number]>) {
      nudges[k] = Math.max(-0.2, Math.min(0.2, (nudges[k] ?? 0) + v * clamp01(weight)));
    }
  }
  return { corpus, nudges, eras };
}

function targetFromFeatures(f: Features, hints: HintProfile): FontStyleVector {
  const t: FontStyleVector = {
    geometric:
      0.5 +
      0.32 * (f.grid - 0.5) +
      0.24 * (f.round - 0.4) +
      0.14 * (f.gloss - 0.25) +
      0.1 * (f.gradient - 0.2) -
      0.3 * (f.texture - 0.35) -
      0.14 * (f.warm - 0.5),
    // Airy, hard-contrast boards read editorial unless a strict grid makes them rational;
    // warm, textured, muted boards read literary; glossy plastic roundness reads monolinear.
    contrast:
      0.1 +
      (0.42 * f.space * f.spread + 0.2 * (1 - f.chroma) * f.space) * (1 - 0.55 * f.grid) +
      0.14 * f.gloss * (1 - f.chroma) * f.dark +
      0.26 * f.texture * f.warm * (1 - f.chroma) * (1 - 0.5 * f.grid) +
      0.2 * f.dark * f.warm * (1 - f.chroma) -
      0.22 * (f.round - 0.35) * (1 - f.texture) -
      0.14 * f.edge * f.grid -
      0.1 * f.chroma * f.hue,
    width:
      0.5 +
      0.14 * (f.space - 0.5) +
      0.18 * (f.gloss - 0.25) +
      0.12 * (f.gradient - 0.2) +
      0.12 * f.dark * f.grid -
      0.3 * (f.edge - 0.45) * f.spread -
      0.12 * f.texture * (1 - f.space),
    xHeight:
      0.58 +
      0.18 * (f.grid - 0.5) +
      0.16 * (f.round - 0.4) +
      0.12 * (f.edge - 0.4) -
      0.26 * (f.space - 0.5) * (1 - f.chroma) -
      0.12 * (f.warm - 0.5) * f.texture,
    roundness: 0.08 + 0.84 * f.round - 0.08 * f.grid * f.edge,
    warmth: 0.08 + 0.6 * f.warm + 0.2 * f.texture + 0.12 * (1 - f.grid) - 0.08 * f.gloss * f.dark,
    technicality:
      0.08 +
      0.34 * f.grid +
      0.16 * f.edge +
      0.2 * (1 - f.warm) +
      0.12 * f.dark +
      0.12 * f.gloss * (1 - f.warm) -
      0.22 * f.texture -
      0.14 * f.round * f.chroma,
    expressiveness:
      0.06 +
      0.44 * f.chroma +
      0.18 * f.hue +
      0.14 * f.gradient +
      0.16 * f.spread * f.edge +
      0.1 * f.depth -
      0.14 * f.space * (1 - f.chroma),
    formality:
      0.3 +
      0.34 * f.space * (1 - f.chroma) +
      0.14 * (1 - f.round) +
      0.12 * f.spread -
      0.3 * f.chroma * f.hue -
      0.16 * f.round +
      0.1 * f.dark * f.warm * (1 - f.chroma),
  };
  for (const key of FONT_STYLE_KEYS) {
    t[key] = round2(clamp01(t[key] + (hints.nudges[key] ?? 0)));
  }
  return t;
}

function eraAffinity(f: Features, hints: HintProfile): Record<FontEra, number> {
  const base: Record<FontEra, number> = {
    swiss: 0.45 * f.grid + 0.3 * f.space + 0.25 * (1 - f.chroma) - 0.15 * f.texture,
    "70s": 0.38 * f.warm + 0.26 * f.chroma + 0.2 * f.texture + 0.16 * f.round - 0.1 * f.grid,
    y2k: 0.3 * f.gloss + 0.24 * f.gradient + 0.2 * f.chroma + 0.12 * (1 - f.warm) + 0.14 * f.round - 0.1 * f.texture,
    "80s": 0.2 * f.dark + 0.35 * f.chroma + 0.2 * f.grid + 0.1 * (1 - f.warm) + 0.15 * f.hue - 0.1 * f.space,
    classical: 0.3 * (1 - f.chroma) + 0.24 * f.warm + 0.2 * f.texture + 0.16 * f.space + 0.1 * f.light - 0.15 * f.gloss,
    victorian: 0.32 * f.texture + 0.24 * f.spread + 0.2 * f.warm + 0.2 * f.edge - 0.12 * f.space,
    deco: 0.26 * f.dark + 0.24 * f.gloss + 0.2 * (1 - f.chroma) + 0.15 * f.space + 0.15 * f.spread - 0.1 * f.texture,
    contemporary: 0.42,
  };
  for (const era of Object.keys(base) as FontEra[]) {
    base[era] = clamp01(Math.max(base[era], hints.eras[era] ?? 0));
  }
  return base;
}

/** Derive the target typographic style vector from measured signals (exported for inspection). */
export function deriveTargetStyle(input: TypographyInput): FontStyleVector {
  return targetFromFeatures(normaliseFeatures(input), buildHints(input));
}

/* ------------------------------------------------------------------ */
/* Scoring                                                             */
/* ------------------------------------------------------------------ */

type Weights = Record<keyof FontStyleVector, number>;

const DISPLAY_WEIGHTS: Weights = {
  geometric: 1,
  contrast: 1.3,
  width: 0.8,
  xHeight: 0.4,
  roundness: 1.1,
  warmth: 0.9,
  technicality: 1,
  expressiveness: 1.2,
  formality: 0.9,
};

const BODY_WEIGHTS: Weights = {
  geometric: 1,
  contrast: 1,
  width: 0.4,
  xHeight: 0.4,
  roundness: 0.9,
  warmth: 0.9,
  technicality: 1,
  expressiveness: 0.5,
  formality: 0.8,
};

const MONO_WEIGHTS: Weights = {
  geometric: 1,
  contrast: 0.6,
  width: 0.6,
  xHeight: 0.3,
  roundness: 1,
  warmth: 1,
  technicality: 0.8,
  expressiveness: 1,
  formality: 0.7,
};

const JITTER = 0.03;
const UBIQUITY_PENALTY = 0.035;

function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function seededJitter(seed: string, role: FontRole, family: string): number {
  return ((fnv1a(`${seed}|${role}|${family}`) % 10000) / 10000 - 0.5) * JITTER;
}

function similarity(style: FontStyleVector, target: FontStyleVector, weights: Weights): number {
  let sum = 0;
  let total = 0;
  for (const key of FONT_STYLE_KEYS) {
    const d = style[key] - target[key];
    sum += weights[key] * d * d;
    total += weights[key];
  }
  return 1 - Math.sqrt(sum / total);
}

function exaggerate(target: FontStyleVector, factor: number): FontStyleVector {
  const out = { ...target };
  for (const key of FONT_STYLE_KEYS) out[key] = clamp01(0.5 + (target[key] - 0.5) * factor);
  return out;
}

function tagBonus(entry: FontFamilyEntry, corpus: string): number {
  if (!entry.tags?.length) return 0;
  let hits = 0;
  for (const tag of entry.tags) if (corpus.includes(` ${tag} `)) hits++;
  return Math.min(0.05, hits * 0.025);
}

interface Scored {
  entry: FontFamilyEntry;
  score: number;
}

interface Context {
  seed: string;
  features: Features;
  hints: HintProfile;
  target: FontStyleVector;
  eras: Record<FontEra, number>;
}

function eraBonus(entry: FontFamilyEntry, ctx: Context): number {
  return 0.12 * (ctx.eras[entry.era] - 0.42);
}

function rank(ctx: Context, role: FontRole, target: FontStyleVector, weights: Weights, extra?: (e: FontFamilyEntry) => number): Scored[] {
  const scored: Scored[] = [];
  for (const entry of FONT_CATALOG) {
    if (!entry.roles.includes(role)) continue;
    if (role === "body" && entry.legibility < 0.78) continue;
    let score = similarity(entry.style, target, weights);
    if (role === "body") score = 0.75 * score + 0.25 * entry.legibility;
    const contextWeight = role === "display" ? 1 : 0.5;
    score += contextWeight * (eraBonus(entry, ctx) + tagBonus(entry, ctx.hints.corpus));
    if (entry.ubiquitous) score -= UBIQUITY_PENALTY;
    if (extra) score += extra(entry);
    score += seededJitter(ctx.seed, role, entry.family);
    scored.push({ entry, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.entry.family.localeCompare(b.entry.family));
}

const SERIF_CLASSES = new Set<FontClassification>([
  "serif-transitional",
  "serif-didone",
  "serif-oldstyle",
  "serif-soft",
  "slab",
]);
const isSerif = (e: FontFamilyEntry): boolean => SERIF_CLASSES.has(e.classification);

function bodyTarget(t: FontStyleVector): FontStyleVector {
  return {
    ...t,
    contrast: Math.min(t.contrast, 0.45),
    expressiveness: round2(t.expressiveness * 0.45),
    width: round2(0.5 + (t.width - 0.5) * 0.3),
    xHeight: Math.max(t.xHeight, 0.6),
  };
}

function pairHarmony(d: FontFamilyEntry, b: FontFamilyEntry, t: FontStyleVector): number {
  let h = 0;
  if (d.family === b.family) {
    // A single-family system only suits quiet, rational boards.
    return d.legibility >= 0.85 && t.expressiveness < 0.3 ? -0.04 : -0.15;
  }
  if (d.superfamily && d.superfamily === b.superfamily) h += 0.04;
  const dSerif = isSerif(d);
  const bSerif = isSerif(b);
  if (dSerif !== bSerif) h += 0.03;
  if (dSerif && bSerif) {
    // Serif on serif works for literary boards when the display clearly out-contrasts the text face.
    const distinct = d.style.contrast - b.style.contrast >= 0.15 || d.classification !== b.classification;
    h += distinct && t.contrast > 0.3 ? 0 : -0.06;
  }
  if (!dSerif && bSerif && d.style.expressiveness < 0.5) h -= 0.04;
  if (!dSerif && !bSerif) {
    if (Math.abs(d.style.geometric - b.style.geometric) < 0.2) h += 0.02;
    const nearTwin = similarity(d.style, b.style, BODY_WEIGHTS) > 0.93;
    if (nearTwin && !(d.superfamily && d.superfamily === b.superfamily)) h -= 0.04;
  }
  if (d.style.expressiveness - b.style.expressiveness >= 0.25) h += 0.03;
  if (b.style.expressiveness > d.style.expressiveness + 0.1) h -= 0.05;
  if (d.classification === b.classification && d.style.expressiveness > 0.6 && b.style.expressiveness > 0.6) h -= 0.08;
  return h;
}

function monoTarget(display: FontFamilyEntry, body: FontFamilyEntry, t: FontStyleVector): FontStyleVector {
  const sans = !isSerif(body) ? body : !isSerif(display) ? display : undefined;
  const out = { ...t };
  for (const key of FONT_STYLE_KEYS) {
    out[key] = sans ? 0.55 * sans.style[key] + 0.45 * t[key] : t[key];
  }
  if (!sans) out.contrast = clamp01(out.contrast + 0.1);
  out.technicality = Math.max(out.technicality, 0.5);
  out.expressiveness = clamp01(0.5 * out.expressiveness + 0.5 * display.style.expressiveness * 0.8);
  return out;
}

/* ------------------------------------------------------------------ */
/* Weights, URL                                                        */
/* ------------------------------------------------------------------ */

function snapWeight(available: number[], desired: number): number {
  let best = available[0] ?? 400;
  for (const w of available) {
    if (Math.abs(w - desired) < Math.abs(best - desired)) best = w;
  }
  return best;
}

function uniqueSorted(values: number[]): number[] {
  return [...new Set(values)].sort((a, b) => a - b);
}

interface UrlFamilySpec {
  family: string;
  weights: number[];
  italicWeights?: number[];
}

/**
 * Build a Google Fonts css2 URL. Families are merged and sorted, axis tuples are sorted
 * (ital before wght, numerically within each), and display=swap is appended.
 */
export function buildGoogleFontsUrl(specs: UrlFamilySpec[]): string {
  const merged = new Map<string, { upright: Set<number>; italic: Set<number> }>();
  for (const spec of specs) {
    const slot = merged.get(spec.family) ?? { upright: new Set<number>(), italic: new Set<number>() };
    for (const w of spec.weights) slot.upright.add(w);
    for (const w of spec.italicWeights ?? []) slot.italic.add(w);
    merged.set(spec.family, slot);
  }
  const params = [...merged.keys()]
    .sort((a, b) => a.localeCompare(b))
    .map((family) => {
      const slot = merged.get(family)!;
      const upright = [...slot.upright].sort((a, b) => a - b);
      const italic = [...slot.italic].sort((a, b) => a - b);
      const name = encodeURIComponent(family).replace(/%20/g, "+");
      const onlyRegular = upright.every((w) => w === 400) && italic.every((w) => w === 400);
      if (italic.length === 0) {
        return onlyRegular ? `family=${name}` : `family=${name}:wght@${upright.join(";")}`;
      }
      if (onlyRegular) {
        return `family=${name}:ital@${upright.length ? "0;1" : "1"}`;
      }
      const tuples = [...upright.map((w) => `0,${w}`), ...italic.map((w) => `1,${w}`)];
      return `family=${name}:ital,wght@${tuples.join(";")}`;
    });
  return `https://fonts.googleapis.com/css2?${params.join("&")}&display=swap`;
}

/* ------------------------------------------------------------------ */
/* Type voice                                                          */
/* ------------------------------------------------------------------ */

const SCALE_RATIOS: Array<[number, string]> = [
  [1.125, "major second"],
  [1.2, "minor third"],
  [1.25, "major third"],
  [1.333, "perfect fourth"],
  [1.414, "augmented fourth"],
  [1.5, "perfect fifth"],
];

function formatEm(v: number): string {
  const r = Math.round(v * 1000) / 1000;
  return `${r === 0 ? 0 : r}em`;
}

function computeVoice(
  f: Features,
  t: FontStyleVector,
  display?: FontFamilyEntry,
  body?: FontFamilyEntry,
): TypeVoice {
  const scaleDrive = clamp01(0.42 * f.space + 0.3 * t.expressiveness + 0.22 * f.spread - 0.3 * f.edge * (1 - f.space) + 0.12);
  const rawRatio = 1.125 + 0.375 * scaleDrive;
  const [scaleRatio, scaleName] = SCALE_RATIOS.reduce((best, cur) =>
    Math.abs(cur[0] - rawRatio) < Math.abs(best[0] - rawRatio) ? cur : best,
  );

  const heaviness = clamp01(
    0.2 + 0.42 * t.expressiveness + 0.22 * f.edge + 0.12 * f.depth - 0.4 * t.contrast - 0.22 * f.space * (1 - f.chroma),
  );
  let displayWeight = Math.round((300 + 600 * heaviness) / 100) * 100;
  if (display) displayWeight = snapWeight(display.weights, displayWeight);
  let headlineWeight = Math.min(900, Math.max(displayWeight, Math.round((displayWeight + 600) / 2 / 100) * 100));
  if (display) headlineWeight = snapWeight(display.weights, headlineWeight);

  const bodyDrive = clamp01(0.5 * f.space + 0.3 * (1 - t.technicality) + 0.2 * (1 - f.edge));
  const bodySerif = body ? isSerif(body) : false;
  const bodySizePx = Math.min(17, 14 + Math.round(3 * bodyDrive) + (bodySerif ? 1 : 0));
  const bodyLineHeight = Math.round((1.4 + 0.25 * clamp01(0.5 * f.space + 0.3 * t.contrast + 0.2 * (1 - f.edge)) + (bodySerif ? 0.05 : 0)) * 20) / 20;
  const bodyTracking = formatEm(bodySizePx <= 14 ? 0 : -0.003 * (bodySizePx - 14));

  const cls = display?.classification;
  const displayCase: TypeVoice["displayCase"] =
    display?.capsOnly ||
    ((cls === "wide-extended" || cls === "condensed") && heaviness > 0.35) ||
    (cls === "squarish-techno" && t.technicality > 0.7 && t.expressiveness > 0.45) ||
    (!display && (t.width > 0.78 || t.width < 0.22))
      ? "uppercase"
      : "none";

  const displaySerif = display ? isSerif(display) : t.contrast > 0.5;
  let displayTrackingValue: number;
  if (displayCase === "uppercase") {
    const wide = display ? display.style.width : t.width;
    displayTrackingValue = 0.02 + 0.08 * t.formality * (1 - wide) + (wide < 0.3 ? 0.01 : 0);
  } else if (displaySerif) {
    displayTrackingValue = -(0.005 + 0.015 * (1 - t.contrast));
  } else {
    displayTrackingValue = -(0.01 + 0.035 * heaviness);
  }

  const rawDisplay = bodySizePx * scaleRatio ** 5;
  const displaySizePx = Math.round(Math.max(30, Math.min(76, rawDisplay)));
  const displayLineHeight =
    Math.round((displayCase === "uppercase" ? 1 : 1.02 + 0.14 * (1 - heaviness) * (displaySerif ? 1 : 0.6)) * 100) / 100;

  const labelCase: TypeVoice["labelCase"] =
    t.technicality > 0.55 || t.formality > 0.66 || f.grid > 0.65 ? "uppercase" : "none";
  const labelTracking = formatEm(labelCase === "uppercase" ? 0.06 + 0.08 * t.formality : 0.01);

  const italicAccents = Boolean(display && display.italics.length > 0 && displaySerif && (t.formality > 0.5 || t.warmth > 0.6));

  const step = (role: TypeScaleStepSpec["role"], power: number, lh: number): TypeScaleStepSpec => {
    const sizePx = Math.round(bodySizePx * scaleRatio ** power);
    return { role, sizePx, lineHeightPx: Math.round(sizePx * lh) };
  };
  const steps: TypeScaleStepSpec[] = [
    { role: "display", sizePx: displaySizePx, lineHeightPx: Math.round(displaySizePx * displayLineHeight) },
    step("h1", 3, 1.12),
    step("h2", 2, 1.2),
    step("h3", 1, 1.3),
    { role: "body", sizePx: bodySizePx, lineHeightPx: Math.round(bodySizePx * bodyLineHeight) },
    step("caption", -1, 1.35),
    { role: "label", sizePx: Math.max(10, Math.round(bodySizePx / scaleRatio ** 1.5)), lineHeightPx: Math.max(14, Math.round((bodySizePx / scaleRatio ** 1.5) * 1.3)) },
  ];

  return {
    scaleRatio,
    scaleName,
    displaySizePx,
    displayWeight,
    headlineWeight,
    displayLineHeight,
    displayTracking: formatEm(displayTrackingValue),
    displayCase,
    bodySizePx,
    bodyLineHeight,
    bodyTracking,
    labelCase,
    labelTracking,
    italicAccents,
    steps,
  };
}

/**
 * Derive type-scale parameters (ratio, display weight and tracking, body size and leading,
 * label casing) from the taste vector. Pass a pick to snap weights to the chosen families.
 */
export function deriveTypeVoice(input: TypographyInput, pick?: Pick<TypographyPick, "display" | "body">): TypeVoice {
  const f = normaliseFeatures(input);
  const t = targetFromFeatures(f, buildHints(input));
  const find = (family?: string) => FONT_CATALOG.find((e) => e.family === family);
  return computeVoice(f, t, find(pick?.display.family), find(pick?.body.family));
}

/* ------------------------------------------------------------------ */
/* Rationale                                                           */
/* ------------------------------------------------------------------ */

const pct = (v: number): string => `${Math.round(v * 100)}%`;

function describeDrivers(input: TypographyInput, f: Features): string[] {
  const out: Array<[number, string]> = [];
  const push = (magnitude: number, text: string) => out.push([magnitude, text]);
  if (f.dark > 0.6) push((f.dark - 0.5) * 1.6, "dark ground");
  else if (f.light > 0.6) push((f.light - 0.5) * 1.2, "light ground");
  if (f.chroma >= 0.55) push((f.chroma - 0.4) * 1.8, `saturated colour (chroma ${input.avgChroma.toFixed(3)})`);
  else if (f.chroma <= 0.2) push((0.35 - f.chroma) * 1.6, "muted, low-chroma palette");
  if (f.warm >= 0.65) push((f.warm - 0.5) * 1.4, "warm palette");
  else if (f.warm <= 0.35) push((0.5 - f.warm) * 1.4, "cool palette");
  if (f.space >= 0.6) push((f.space - 0.4) * 1.4, `generous negative space (${pct(input.negativeSpaceRatio)})`);
  else if (f.space <= 0.3) push((0.5 - f.space) * 1.4, `dense composition (${pct(input.negativeSpaceRatio)} calm area)`);
  if (f.grid >= 0.62) push((f.grid - 0.4) * 1.4, `orthogonal grid (${pct(input.gridLinearity)} axis-aligned edges)`);
  else if (f.grid <= 0.32) push((0.5 - f.grid) * 1.4, `loose organic edges (${pct(input.gridLinearity)} axis-aligned)`);
  if (f.texture >= 0.55) push((f.texture - 0.35) * 1.5, `tactile surface texture (${input.textureEnergy.toFixed(2)})`);
  else if (f.texture <= 0.15) push((0.35 - f.texture) * 1.0, "smooth, flat surfaces");
  if (f.spread >= 0.7) push((f.spread - 0.5) * 1.2, "hard tonal contrast");
  else if (f.spread <= 0.25) push((0.5 - f.spread) * 1.0, "soft tonal range");
  if (f.edge >= 0.7) push((f.edge - 0.5) * 1.2, "busy fine detail");
  if (f.measured.round && Math.abs(f.round - 0.5) > 0.2) push(Math.abs(f.round - 0.5) * 1.6, f.round > 0.5 ? `rounded corners (${f.round.toFixed(2)})` : "crisp square corners");
  if (f.measured.gloss && f.gloss > 0.5) push((f.gloss - 0.3) * 1.6, `glossy highlights (${f.gloss.toFixed(2)})`);
  if (f.measured.gradient && f.gradient > 0.4) push((f.gradient - 0.2) * 1.4, "smooth colour gradients");
  if (f.measured.depth && f.depth > 0.55) push((f.depth - 0.3) * 1.2, "deep elevation and 3D depth");
  if (f.measured.hue && f.hue > 0.6) push((f.hue - 0.4) * 1.4, "wide hue range");
  return out
    .sort((a, b) => b[0] - a[0] || a[1].localeCompare(b[1]))
    .slice(0, 4)
    .map(([, text]) => text);
}

const TRAIT_WORDS: Record<keyof FontStyleVector, [string, string]> = {
  geometric: ["calligraphic, humanist skeleton", "constructed geometric skeleton"],
  contrast: ["monolinear strokes", "high stroke contrast"],
  width: ["compressed proportions", "extended proportions"],
  xHeight: ["small, classical x-height", "large x-height"],
  roundness: ["sharp terminals", "soft rounded terminals"],
  warmth: ["cool, mechanical tone", "warm, hand-touched tone"],
  technicality: ["literary character", "engineered, technical character"],
  expressiveness: ["quiet neutrality", "loud display personality"],
  formality: ["casual voice", "formal, composed voice"],
};

const ROLE_MEANS: Record<FontRole, FontStyleVector> = (() => {
  const out = {} as Record<FontRole, FontStyleVector>;
  for (const role of ["display", "body", "mono"] as FontRole[]) {
    const members = FONT_CATALOG.filter((e) => e.roles.includes(role));
    const mean = {} as FontStyleVector;
    for (const key of FONT_STYLE_KEYS) {
      mean[key] = members.reduce((sum, e) => sum + e.style[key], 0) / Math.max(1, members.length);
    }
    out[role] = mean;
  }
  return out;
})();

/** Name the traits where the target departs most from a typical family and this family follows. */
function explainFamily(entry: FontFamilyEntry, target: FontStyleVector, role: FontRole): string {
  const mean = ROLE_MEANS[role];
  const traits = FONT_STYLE_KEYS.map((key) => ({
    key,
    pull: target[key] - mean[key],
    lean: entry.style[key] - mean[key],
  }))
    .filter((x) => Math.abs(x.pull) >= 0.1 && Math.sign(x.lean) === Math.sign(x.pull) && Math.abs(x.lean) >= 0.05)
    .sort((a, b) => Math.abs(b.pull) * Math.min(1, Math.abs(b.lean) / Math.abs(b.pull)) - Math.abs(a.pull) * Math.min(1, Math.abs(a.lean) / Math.abs(a.pull)) || a.key.localeCompare(b.key))
    .slice(0, 2)
    .map((x) => TRAIT_WORDS[x.key][x.pull > 0 ? 1 : 0]);
  return traits.length ? traits.join(" and ") : "a balanced fit across every trait";
}

const CLASS_LABEL: Record<FontClassification, string> = {
  "neo-grotesk": "neo-grotesk",
  grotesk: "grotesk",
  "geometric-sans": "geometric sans",
  "humanist-sans": "humanist sans",
  "rounded-sans": "rounded sans",
  "squarish-techno": "squarish techno sans",
  "display-expressive": "expressive display sans",
  "wide-extended": "extended sans",
  condensed: "condensed sans",
  "serif-transitional": "transitional serif",
  "serif-didone": "didone serif",
  "serif-oldstyle": "old-style serif",
  "serif-soft": "soft serif",
  slab: "slab serif",
  monospace: "monospace",
  playful: "playful display",
};

const DISPLAY_ROLE: Partial<Record<FontClassification, string>> = {
  "serif-didone": "high-contrast headlines & pull quotes",
  "serif-transitional": "editorial headlines & pull quotes",
  "serif-oldstyle": "literary headlines & section titles",
  "serif-soft": "warm headlines & focal statements",
  slab: "sturdy headlines & signage",
  condensed: "stacked poster headlines",
  "wide-extended": "wide statement headlines",
  "squarish-techno": "technical headings & numerals",
  "rounded-sans": "friendly headings & callouts",
  playful: "playful headlines & stickers",
  "display-expressive": "expressive titles & focal headers",
};

/* ------------------------------------------------------------------ */
/* Public matcher                                                      */
/* ------------------------------------------------------------------ */

/** Score the whole catalog against the measured taste and return a pairing with rationale. */
export function selectTypography(input: TypographyInput): TypographyPick {
  const features = normaliseFeatures(input);
  const hints = buildHints(input);
  const target = targetFromFeatures(features, hints);
  const ctx: Context = {
    seed: input.slug ?? input.name ?? "",
    features,
    hints,
    target,
    eras: eraAffinity(features, hints),
  };

  const displayRanked = rank(ctx, "display", exaggerate(target, 1.2), DISPLAY_WEIGHTS);
  const bodyRanked = rank(ctx, "body", bodyTarget(target), BODY_WEIGHTS);

  const POOL = 10;
  let best: { d: Scored; b: Scored; score: number } | undefined;
  for (const d of displayRanked.slice(0, POOL)) {
    for (const b of bodyRanked.slice(0, POOL)) {
      const score = d.score + 0.85 * b.score + pairHarmony(d.entry, b.entry, target);
      if (
        !best ||
        score > best.score + 1e-9 ||
        (Math.abs(score - best.score) <= 1e-9 &&
          `${d.entry.family}|${b.entry.family}` < `${best.d.entry.family}|${best.b.entry.family}`)
      ) {
        best = { d, b, score };
      }
    }
  }
  const display = best!.d;
  const body = best!.b;

  const mTarget = monoTarget(display.entry, body.entry, target);
  const monoRanked = rank(ctx, "mono", mTarget, MONO_WEIGHTS, (e) =>
    e.superfamily && (e.superfamily === body.entry.superfamily || e.superfamily === display.entry.superfamily) ? 0.06 : 0,
  );
  const mono = monoRanked[0]!;

  const voice = computeVoice(features, target, display.entry, body.entry);

  const displayWeights = uniqueSorted([voice.displayWeight, voice.headlineWeight]);
  const displayItalics = voice.italicAccents ? display.entry.italics.filter((w) => displayWeights.includes(w)) : [];
  const bodyWeights = uniqueSorted([400, 500, 600].map((w) => snapWeight(body.entry.weights, w)));
  const bodyItalics = body.entry.italics.includes(400) ? [400] : [];
  const monoWeights = uniqueSorted([400, 500].map((w) => snapWeight(mono.entry.weights, w)));

  const makePick = (s: Scored, weights: number[], italics: number[], role: string): TypographyRolePick => ({
    family: s.entry.family,
    weights,
    role,
    italicWeights: italics,
    classification: s.entry.classification,
    era: s.entry.era,
    variable: s.entry.variable,
    score: round2(s.score),
  });

  const displayPick = makePick(
    display,
    displayWeights,
    displayItalics,
    DISPLAY_ROLE[display.entry.classification] ?? "display headings & numerals",
  );
  const bodyPick = makePick(
    body,
    bodyWeights,
    bodyItalics,
    isSerif(body.entry) ? "long-form reading & body copy" : "UI body, cards & controls",
  );
  const monoPick = makePick(mono, monoWeights, [], "tokens, indices & specs");

  const googleFontsUrl = buildGoogleFontsUrl([
    { family: displayPick.family, weights: displayPick.weights, italicWeights: displayPick.italicWeights },
    { family: bodyPick.family, weights: bodyPick.weights, italicWeights: bodyPick.italicWeights },
    { family: monoPick.family, weights: monoPick.weights },
  ]);

  const alt = (ranked: Scored[], exclude: string): FontAlternate[] =>
    ranked
      .filter((s) => s.entry.family !== exclude)
      .slice(0, 3)
      .map((s) => ({ family: s.entry.family, classification: s.entry.classification, score: round2(s.score) }));

  const drivers = describeDrivers(input, features);
  const sameFamily = displayPick.family === bodyPick.family;
  const rationale = [
    `Measured: ${drivers.length ? drivers.join(", ") : "balanced, mid-range signals"}.`,
    `Display ${displayPick.family} (${CLASS_LABEL[display.entry.classification]}, ${display.entry.era}) for ${explainFamily(display.entry, exaggerate(target, 1.2), "display")}.`,
    sameFamily
      ? `Body stays in ${bodyPick.family} for a single-family system.`
      : `Body ${bodyPick.family} (${CLASS_LABEL[body.entry.classification]}) for ${explainFamily(body.entry, bodyTarget(target), "body")}, legibility ${body.entry.legibility.toFixed(2)}.`,
    `Mono ${monoPick.family} echoes ${explainFamily(mono.entry, mTarget, "mono")}.`,
    `Voice: ${voice.scaleName} scale (${voice.scaleRatio}), display ${voice.displayWeight}${voice.displayCase === "uppercase" ? " in caps" : ""}, ${voice.labelCase === "uppercase" ? "uppercase" : "sentence-case"} labels.`,
  ].join(" ");

  const swaps = `${CLASS_LABEL[display.entry.classification]} pairing: ${displayPick.family} + ${bodyPick.family} + ${monoPick.family} (open-licence Google Fonts)`;

  return {
    display: displayPick,
    body: bodyPick,
    mono: monoPick,
    googleFontsUrl,
    swaps: swaps.charAt(0).toUpperCase() + swaps.slice(1),
    rationale,
    drivers,
    target,
    voice,
    alternates: {
      display: alt(displayRanked, displayPick.family),
      body: alt(bodyRanked, bodyPick.family),
      mono: alt(monoRanked, monoPick.family),
    },
  };
}

/**
 * Board-level material readings accepted by the adapter. Structurally compatible with the
 * material analyzer's board signals and the digest's form profile; every field is optional.
 */
export interface MaterialReadings extends TypographyMaterialInput {
  /** Median corner radius / shorter side (0 sharp .. 0.5 pill). Null means no shapes were measured. */
  cornerRadiusRatio?: number | null;
  /** Alias used by form profiles. */
  gloss?: number;
  /** Alias used by form profiles. */
  gradient?: number;
}

function readMaterial(source: MaterialReadings | undefined): TypographyMaterialInput {
  if (!source) return {};
  const out: TypographyMaterialInput = {};
  const gloss = source.glossiness ?? source.gloss;
  const gradient = source.gradientShare ?? source.gradient;
  if (isNum(gloss)) out.glossiness = clamp01(gloss);
  if (isNum(gradient)) out.gradientShare = clamp01(gradient);
  if (isNum(source.depth)) out.depth = clamp01(source.depth);
  if (isNum(source.hueDiversity)) out.hueDiversity = clamp01(source.hueDiversity);
  // A roundness of 0 with no measured shapes is "unknown", not "sharp".
  if (source.cornerRadiusRatio !== null) {
    if (isNum(source.roundness)) out.roundness = clamp01(source.roundness);
    else if (isNum(source.cornerRadiusRatio)) out.roundness = clamp01(source.cornerRadiusRatio / 0.5);
  }
  return out;
}

/**
 * Convenience adapter from the analyzer's digest and signals to a TypographyInput.
 * Material readings come from `material` first, then from `digest.form` when present.
 */
export function typographyInputFromDigest(
  digest: Pick<VisualDigest, "slug" | "name" | "polarity" | "warmth" | "avgLuminance" | "avgChroma" | "pins"> & {
    form?: MaterialReadings;
  },
  signals: VisualSignals,
  material?: MaterialReadings,
): TypographyInput {
  return {
    slug: digest.slug,
    name: digest.name,
    pinTitles: digest.pins.map((p) => p.title).filter(Boolean),
    polarity: digest.polarity,
    warmth: digest.warmth,
    avgLuminance: digest.avgLuminance,
    avgChroma: digest.avgChroma,
    contrastSpread: signals.contrastSpread,
    edgeDensity: signals.edgeDensity,
    negativeSpaceRatio: signals.negativeSpaceRatio,
    gridLinearity: signals.gridLinearity,
    textureEnergy: signals.textureEnergy,
    densityClass: signals.densityClass,
    geometryClass: signals.geometryClass,
    ...readMaterial(digest.form),
    ...readMaterial(material),
  };
}
