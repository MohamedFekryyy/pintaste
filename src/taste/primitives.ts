import type { FormProfile, TasteMedium } from "../types.js";

/**
 * Primitive library for starter canvases.
 *
 * Each primitive is a small, self-contained visual treatment (a material, a
 * light behaviour, a frame, a control set) written against `--taste-*` tokens.
 * Primitives are scored against the measured FormProfile and the canvas is
 * composed from the best-scoring ones, so a glossy icon board, a matte
 * architecture board and a grainy print board produce different pieces rather
 * than one template with different numbers.
 */

export interface PrimitiveContext {
  name: string;
  slug: string;
  form: FormProfile;
  accents: string[];
  copy: CopyBank;
}

export type PrimitiveFamily = "surface" | "light" | "texture" | "frame" | "type";

export interface Primitive {
  id: string;
  family: PrimitiveFamily;
  title: string;
  /** CSS recipe summary shown as the tile caption. */
  recipe: (ctx: PrimitiveContext) => string;
  score: (ctx: PrimitiveContext) => number;
  css: string;
  html: (ctx: PrimitiveContext) => string;
}

export interface CopyBank {
  displaySample: string;
  headlineSample: string;
  sectionSample: string;
  bodySample: string;
  captionSample: string;
  primaryAction: string;
  secondaryAction: string;
  fieldPlaceholder: string;
  metricLabel: string;
  metricValue: string;
  kicker: string;
  italicWord: string;
  /** Distinct lines per piece so the canvas never repeats a large line. */
  fontDisplay: string;
  fontBody: string;
  sceneTitle: string;
  sceneBody: string;
  posterLine: string;
  altMetric: string;
  altMetricLabel: string;
  tileLabels: [string, string, string];
}

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const w = (form: FormProfile, m: TasteMedium) => form.mediumWeights[m] ?? 0;
const is = (cond: boolean) => (cond ? 1 : 0);

/** Stable 0..1 hash so ties between similar boards break differently per slug. */
export function slugJitter(slug: string, salt: string): number {
  let h = 2166136261;
  const s = `${slug}::${salt}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

/** Percent-encoded so the SVG namespace is not mistaken for an external load. */
export function svgDataUri(svg: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

const MINERAL_NOISE = svgDataUri(
  "<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3' seed='3'/><feColorMatrix values='0 0 0 0 .4  0 0 0 0 .38  0 0 0 0 .35  0 0 0 .2 0'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>",
);

const SQUIRCLE_CSS = `
    .sq { border-radius: var(--taste-radius-icon, 22.37%); }
    @supports (corner-shape: superellipse(2)) { .sq { corner-shape: superellipse(1.8); border-radius: calc(var(--taste-radius-icon-px, 36px) * 1.35); } }`;

const GRAIN_OVERLAY_CSS = `
    .grain::after { content: ""; position: absolute; inset: 0; pointer-events: none; border-radius: inherit;
      background-image: var(--taste-grain, none); mix-blend-mode: var(--taste-grain-blend, overlay); opacity: var(--taste-grain-opacity, .3); }`;

export const PRIMITIVES: Primitive[] = [
  {
    id: "glass-squircle-tile",
    family: "surface",
    title: "Glass squircle tile",
    recipe: () => "superellipse 22% · top specular · dispersion rim · emissive bloom",
    score: ({ form }) =>
      clamp01(
        (form.cornerModel === "squircle" ? 0.35 : form.cornerModel === "round" ? 0.15 : 0) +
          form.gloss * 0.3 +
          form.isolation * 0.15 +
          w(form, "render") * 0.2 +
          form.glass * 0.1,
      ),
    css: `${SQUIRCLE_CSS}
    .gst-stage { display: flex; gap: 22px; align-items: center; justify-content: center; padding: 34px 20px; }
    .gst { --s: 112px; inline-size: var(--s); aspect-ratio: 1; position: relative; isolation: isolate; display: grid; place-items: center;
      background: radial-gradient(120% 80% at 50% -10%, rgba(255,255,255,.24), transparent 55%), linear-gradient(180deg, color-mix(in oklch, var(--taste-surface) 70%, #fff 8%), color-mix(in oklch, var(--taste-ground) 85%, #000));
      box-shadow: var(--taste-highlight, inset 0 1px 0 rgba(255,255,255,.2)), inset 0 -12px 24px rgba(0,0,0,.4), var(--taste-shadow-raised, 0 24px 48px -18px rgba(0,0,0,.6)), var(--taste-glow, 0 0 0 transparent); }
    .gst::before { content: ""; position: absolute; inset: 0; border-radius: inherit; padding: 2px;
      background: var(--taste-rim, conic-gradient(from 210deg, var(--taste-accent), var(--taste-accent-2, #fff), var(--taste-accent))); filter: saturate(1.2);
      -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude; }
    .gst::after { content: ""; position: absolute; inset: 24%; border-radius: 50%; z-index: -1; filter: blur(14px);
      background: radial-gradient(circle, color-mix(in oklch, var(--gst-hue, var(--taste-accent)) 70%, transparent), transparent 70%); }
    .gst i { inline-size: 38%; aspect-ratio: 1; border-radius: 30%; background: linear-gradient(160deg, #fff, color-mix(in oklch, var(--gst-hue, var(--taste-accent)) 60%, #fff)); box-shadow: 0 0 22px color-mix(in oklch, var(--gst-hue, var(--taste-accent)) 70%, transparent); }
    .gst.small { --s: 76px; }`,
    html: ({ accents }) => {
      const hues = [accents[0], accents[1] ?? accents[0], accents[2] ?? accents[0]];
      return `<div class="gst-stage">
      <div class="gst sq small" style="--gst-hue:${esc(hues[1])}"><i></i></div>
      <div class="gst sq" style="--gst-hue:${esc(hues[0])}"><i></i></div>
      <div class="gst sq small" style="--gst-hue:${esc(hues[2])}"><i></i></div>
    </div>`;
    },
  },
  {
    id: "aura-widget",
    family: "light",
    title: "Aura widget",
    recipe: () => "radial aura from the rim · dark core · tabular hero numerals",
    score: ({ form }) =>
      clamp01(form.glow * 0.35 + form.gradient * 0.25 + form.hueDiversity * 0.15 + (form.cornerModel === "squircle" || form.cornerModel === "round" ? 0.2 : 0) + w(form, "render") * 0.1),
    css: `${SQUIRCLE_CSS}
    .aura-stage { display: flex; gap: 18px; justify-content: center; padding: 28px 20px; }
    .aura { inline-size: 176px; aspect-ratio: 1; padding: 18px; display: grid; align-content: center; justify-items: center; gap: 6px; color: #fff;
      background: radial-gradient(closest-side, color-mix(in oklch, var(--aura) 12%, #050507) 32%, color-mix(in oklch, var(--aura) 55%, #050507) 64%, var(--aura) 92%, color-mix(in oklch, var(--aura) 40%, #fff));
      box-shadow: inset 0 0 0 1px rgba(255,255,255,.22), inset 0 2px 0 rgba(255,255,255,.3), 0 24px 50px -20px color-mix(in oklch, var(--aura) 70%, transparent); }
    .aura .lbl { font: 500 10px/1 var(--taste-mono); letter-spacing: .08em; text-transform: uppercase; opacity: .8; }
    .aura .val { font: 500 38px/1 var(--taste-display); font-variant-numeric: tabular-nums; letter-spacing: -.02em; }
    @media (prefers-reduced-motion: no-preference) { .aura { background-size: 140% 140%; animation: aura-drift 12s ease-in-out infinite alternate; } }
    @keyframes aura-drift { from { background-position: 30% 30%; } to { background-position: 70% 60%; } }`,
    html: ({ accents, copy }) => `<div class="aura-stage">
      <div class="aura sq" style="--aura:${esc(accents[0])}"><span class="lbl">${esc(copy.altMetricLabel)}</span><span class="val">${esc(copy.altMetric)}</span></div>
      <div class="aura sq" style="--aura:${esc(accents[1] ?? accents[0])}"><span class="lbl">${esc(copy.kicker)}</span><span class="val">87%</span></div>
    </div>`,
  },
  {
    id: "mesh-gradient-field",
    family: "light",
    title: "Mesh gradient field",
    recipe: ({ accents }) => `${Math.min(4, accents.length)} radial blooms · measured accent hues`,
    score: ({ form }) => clamp01(form.gradient * 0.5 + form.hueDiversity * 0.35 + (1 - form.grain) * 0.1 + w(form, "illustration") * 0.05),
    css: `
    .mesh { block-size: 200px; margin: 22px; border-radius: var(--taste-radius-panel); position: relative; overflow: hidden;
      background: radial-gradient(45% 60% at 20% 30%, var(--m1), transparent 70%), radial-gradient(40% 55% at 78% 25%, var(--m2), transparent 70%),
        radial-gradient(50% 60% at 60% 85%, var(--m3), transparent 70%), radial-gradient(35% 45% at 30% 85%, var(--m4), transparent 70%), var(--taste-ground); }`,
    html: ({ accents }) =>
      `<div class="mesh" style="--m1:${esc(accents[0])};--m2:${esc(accents[1] ?? accents[0])};--m3:${esc(accents[2] ?? accents[0])};--m4:${esc(accents[3] ?? accents[1] ?? accents[0])}"></div>`,
  },
  {
    id: "grain-gradient-field",
    family: "texture",
    title: "Grain gradient field",
    recipe: () => "blurred radial light · fractal-noise grain overlay",
    score: ({ form }) => clamp01(form.grain * 0.55 + form.gradient * 0.35 + w(form, "print") * 0.1),
    css: `${GRAIN_OVERLAY_CSS}
    .gfield { block-size: 210px; margin: 22px; position: relative; isolation: isolate; overflow: hidden; border-radius: var(--taste-radius-panel);
      background: radial-gradient(40% 55% at 35% 45%, var(--g1), transparent 70%), radial-gradient(45% 60% at 70% 55%, var(--g2), transparent 70%),
        radial-gradient(70% 70% at 50% 110%, var(--g3), transparent 80%), var(--taste-ground); }
    .gfield::before { content: ""; position: absolute; inset: -12%; background: inherit; filter: blur(32px); z-index: -1; }`,
    html: ({ accents }) =>
      `<div class="gfield grain" style="--g1:${esc(accents[0])};--g2:${esc(accents[1] ?? accents[0])};--g3:${esc(accents[2] ?? accents[0])}"></div>`,
  },
  {
    id: "soft-gradient-tile",
    family: "surface",
    title: "Soft gradient tile",
    recipe: () => "soft radius · two-stop matte gradient · tinted ambient shadow",
    score: ({ form }) =>
      clamp01(
        form.gradient * 0.35 +
          (form.cornerModel === "soft" || form.cornerModel === "round" ? 0.3 : form.cornerModel === "pill" ? 0.2 : 0) +
          (1 - form.gloss) * 0.15 +
          w(form, "ui") * 0.1 +
          w(form, "illustration") * 0.1,
      ),
    css: `${GRAIN_OVERLAY_CSS}
    .soft-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; padding: 22px; }
    .soft { min-block-size: 150px; padding: 18px; border-radius: var(--taste-radius-panel); position: relative; overflow: hidden; display: flex; flex-direction: column; justify-content: space-between;
      background: linear-gradient(160deg, color-mix(in oklch, var(--t) 55%, #fff), var(--t) 75%); color: var(--taste-ink);
      box-shadow: 0 18px 40px -22px color-mix(in oklch, var(--t) 70%, #000); transition: transform var(--taste-duration) var(--taste-ease), filter var(--taste-duration) var(--taste-ease); }
    .soft:hover { transform: translateY(-2px); filter: saturate(1.06); }
    .soft b { font: 400 22px/1.05 var(--taste-display); letter-spacing: -.01em; }
    .soft span { font: 500 11px/1 var(--taste-mono); letter-spacing: .06em; text-transform: uppercase; opacity: .7; }
    @media (prefers-reduced-motion: reduce) { .soft { transition: none; } .soft:hover { transform: none; } }`,
    html: ({ accents, copy }) => `<div class="soft-row">
      ${[0, 1, 2]
        .map(
          (i) =>
            `<div class="soft grain" style="--t:${esc(accents[i] ?? accents[0])}"><span>0${i + 1}</span><b>${esc(copy.tileLabels[i])} →</b></div>`,
        )
        .join("")}
    </div>`,
  },
  {
    id: "editorial-plate",
    family: "frame",
    title: "Editorial plate",
    recipe: () => "paper margin · 2px plate corners · registration marks · mono caption",
    score: ({ form }) =>
      clamp01(w(form, "print") * 0.55 + (form.cornerModel === "sharp" || form.cornerModel === "soft" ? 0.15 : 0) + (1 - form.gloss) * 0.15 + form.grain * 0.15),
    css: `
    .plate { padding: 26px 30px 22px; }
    .plate figure { margin: 0; position: relative; }
    .plate .art { block-size: 190px; border-radius: 2px; outline: 1px solid var(--taste-line);
      background: radial-gradient(60% 70% at 30% 40%, var(--p1), transparent 72%), radial-gradient(50% 60% at 75% 60%, var(--p2), transparent 70%), color-mix(in oklch, var(--taste-ground) 80%, var(--taste-ink)); }
    .plate figure::before, .plate figure::after { content: ""; position: absolute; inline-size: 14px; block-size: 14px;
      background: linear-gradient(var(--taste-accent), var(--taste-accent)) center / 1px 100% no-repeat, linear-gradient(var(--taste-accent), var(--taste-accent)) center / 100% 1px no-repeat; }
    .plate figure::before { inset-block-start: -7px; inset-inline-start: -7px; }
    .plate figure::after { inset-block-end: -7px; inset-inline-end: -7px; }
    .plate figcaption { margin-top: 12px; display: flex; justify-content: space-between; font: 400 10px/1 var(--taste-mono); letter-spacing: .06em; text-transform: uppercase; color: var(--taste-ink-soft); }`,
    html: ({ accents, copy, name }) => `<div class="plate"><figure>
      <div class="art" style="--p1:${esc(accents[0])};--p2:${esc(accents[1] ?? accents[0])}"></div>
      <figcaption><span>Plate 1 · ${esc(name)}</span><span>${esc(copy.captionSample)}</span></figcaption>
    </figure></div>`,
  },
  {
    id: "steel-frame",
    family: "frame",
    title: "Steel-and-glass frame",
    recipe: () => "2px ink mullions · unequal panes · glass reflection streak",
    score: ({ form }) =>
      clamp01(
        (form.cornerModel === "sharp" ? 0.35 : 0) + w(form, "photo") * 0.3 + (form.materialModel === "matte" ? 0.15 : 0) + (1 - form.gradient) * 0.1 + (1 - form.hueDiversity) * 0.1,
      ),
    css: `
    .steel { margin: 24px; aspect-ratio: 16 / 7; border: var(--taste-stroke, 2px) solid var(--taste-stroke-color, var(--taste-ink)); position: relative;
      background:
        linear-gradient(90deg, transparent calc(38% - 1px), var(--taste-stroke-color, var(--taste-ink)) 0 calc(38% + 1px), transparent 0 calc(69% - 1px), var(--taste-stroke-color, var(--taste-ink)) 0 calc(69% + 1px), transparent 0),
        linear-gradient(180deg, transparent calc(26% - 1px), var(--taste-stroke-color, var(--taste-ink)) 0 calc(26% + 1px), transparent 0),
        linear-gradient(115deg, transparent 30%, rgba(255,255,255,.35) 38%, transparent 46%),
        linear-gradient(100deg, color-mix(in oklch, var(--taste-accent) 14%, var(--taste-surface)), var(--taste-surface)); }`,
    html: () => `<div class="steel" role="img" aria-label="Steel frame with unequal glass panes"></div>`,
  },
  {
    id: "mineral-panel",
    family: "texture",
    title: "Mineral panel",
    recipe: () => "matte stone noise · board seams · side daylight wash",
    score: ({ form }) =>
      clamp01((form.materialModel === "matte" ? 0.3 : 0) + w(form, "photo") * 0.25 + (1 - form.hueDiversity) * 0.15 + (form.cornerModel === "sharp" ? 0.15 : 0) + (1 - form.gloss) * 0.15),
    css: `
    .mineral { margin: 22px; block-size: 180px; position: relative;
      background:
        linear-gradient(180deg, transparent 59px, rgba(0,0,0,.05) 59px 60px) 0 0 / 100% 60px,
        ${MINERAL_NOISE},
        linear-gradient(100deg, color-mix(in oklch, var(--taste-surface) 85%, #fff), color-mix(in oklch, var(--taste-surface) 88%, var(--taste-ink))); }
    .mineral::after { content: ""; position: absolute; inset: 0; background: linear-gradient(100deg, rgba(255,252,245,.5), transparent 60%); }`,
    html: () => `<div class="mineral" role="img" aria-label="Matte mineral surface"></div>`,
  },
  {
    id: "lightbox-aperture",
    family: "light",
    title: "Emissive aperture",
    recipe: () => "one lit opening · accent glow bleeding into a dark wall",
    score: ({ form }) => clamp01(form.glow * 0.4 + (form.cornerModel === "sharp" ? 0.25 : 0.05) + (1 - form.hueDiversity) * 0.2 + w(form, "photo") * 0.15),
    css: `
    .lb-wall { margin: 22px; padding: 34px; background: color-mix(in oklch, var(--taste-accent) 30%, #0b0d0d); }
    .lb { aspect-ratio: 3.2 / 1; background: repeating-linear-gradient(90deg, rgba(255,255,255,.08) 0 1px, transparent 1px 22px),
        radial-gradient(60% 80% at 50% 50%, color-mix(in oklch, var(--taste-accent) 35%, #fff), var(--taste-accent) 45%, color-mix(in oklch, var(--taste-accent) 70%, #000));
      box-shadow: 0 0 80px 10px color-mix(in oklch, var(--taste-accent) 35%, transparent), inset 0 0 40px rgba(0,0,0,.3); }`,
    html: () => `<div class="lb-wall"><div class="lb" role="img" aria-label="Emissive light aperture"></div></div>`,
  },
  {
    id: "daylight-wash",
    family: "light",
    title: "Daylight wash",
    recipe: () => "single directional falloff · contact shadow under one object",
    score: ({ form }) => clamp01(w(form, "photo") * 0.4 + (form.primaryMode === "light" ? 0.25 : 0) + (1 - form.glow) * 0.2 + (1 - form.gloss) * 0.15),
    css: `
    .wash { margin: 22px; block-size: 180px; position: relative; background: linear-gradient(100deg, color-mix(in oklch, var(--taste-ground) 70%, #fff), var(--taste-ground) 55%, color-mix(in oklch, var(--taste-ground) 88%, var(--taste-ink))); }
    .wash .obj { position: absolute; left: 58%; bottom: 34px; inline-size: 92px; block-size: 52px; background: var(--taste-accent); box-shadow: var(--taste-shadow, 0 18px 32px -24px rgba(0,0,0,.35)); }`,
    html: () => `<div class="wash"><div class="obj"></div></div>`,
  },
  {
    id: "flat-shape-set",
    family: "surface",
    title: "Flat shape set",
    recipe: ({ accents }) => `${Math.min(4, accents.length)} flat fills · no stroke · no shadow`,
    score: ({ form }) => clamp01(form.flatness * 0.4 + w(form, "illustration") * 0.35 + form.hueDiversity * 0.15 + (1 - form.gloss) * 0.1),
    css: `
    .shapes { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0; margin: 22px; block-size: 170px; }
    .shapes i { display: block; }
    .shapes i:nth-child(1) { background: var(--s1); border-radius: 0 0 999px 0; }
    .shapes i:nth-child(2) { background: var(--s2); border-radius: 999px; }
    .shapes i:nth-child(3) { background: var(--s3); clip-path: polygon(0 100%, 50% 0, 100% 100%); }
    .shapes i:nth-child(4) { background: var(--s4); border-radius: 999px 999px 0 0; }`,
    html: ({ accents }) =>
      `<div class="shapes" style="--s1:${esc(accents[0])};--s2:${esc(accents[1] ?? accents[0])};--s3:${esc(accents[2] ?? accents[0])};--s4:${esc(accents[3] ?? accents[1] ?? accents[0])}"><i></i><i></i><i></i><i></i></div>`,
  },
  {
    id: "layered-cards",
    family: "surface",
    title: "Layered UI cards",
    recipe: () => "stacked surfaces · elevation tokens · panel radius",
    score: ({ form }) => clamp01(w(form, "ui") * 0.5 + form.depth * 0.25 + (form.cornerModel === "soft" || form.cornerModel === "round" ? 0.15 : 0) + form.flatness * 0.1),
    css: `
    .stack { position: relative; block-size: 200px; margin: 22px; }
    .stack div { position: absolute; inline-size: 62%; block-size: 120px; border-radius: var(--taste-radius-panel); background: var(--taste-surface);
      border: 1px solid var(--taste-line); box-shadow: var(--taste-shadow, 0 12px 30px -18px rgba(0,0,0,.35)); padding: 14px; font: 500 12px/1.3 var(--taste-sans); color: var(--taste-ink-soft); }
    .stack div:nth-child(1) { left: 0; top: 0; }
    .stack div:nth-child(2) { left: 19%; top: 40px; }
    .stack div:nth-child(3) { left: 38%; top: 80px; background: var(--taste-accent); color: var(--taste-accent-ink); border-color: transparent; }`,
    html: ({ copy }) =>
      `<div class="stack"><div>${esc(copy.kicker)}</div><div>${esc(copy.tileLabels[1])}</div><div>${esc(copy.primaryAction)}</div></div>`,
  },
  {
    id: "type-poster",
    family: "type",
    title: "Type poster",
    recipe: () => "display face at poster scale · one italic word · mono folio",
    score: ({ form }) => clamp01(w(form, "print") * 0.4 + form.flatness * 0.15 + (1 - form.gloss) * 0.15 + (1 - form.depth) * 0.15 + w(form, "illustration") * 0.15),
    css: `
    .poster { margin: 22px; padding: 26px; background: var(--taste-surface); display: grid; gap: 14px; }
    .poster h4 { margin: 0; font: 400 56px/0.95 var(--taste-display); letter-spacing: var(--taste-tracking-display, -0.02em); }
    .poster h4 em { font-style: italic; color: var(--taste-accent-text, var(--taste-accent)); }
    .poster .folio { display: flex; justify-content: space-between; font: 400 10px/1 var(--taste-mono); letter-spacing: .08em; text-transform: uppercase; color: var(--taste-ink-soft); }`,
    html: ({ copy, name }) => `<div class="poster">
      <h4>${esc(copy.posterLine.split(" ")[0] ?? "Field")} <em>${esc(copy.posterLine.split(" ").slice(1).join(" ") || copy.italicWord)}</em></h4>
      <div class="folio"><span>${esc(name)}</span><span>No. 01</span></div>
    </div>`,
  },
  {
    id: "hero-numerals",
    family: "type",
    title: "Hero numerals",
    recipe: () => "tabular display numerals · tiny uppercase mono label",
    score: ({ form }) => clamp01(w(form, "render") * 0.35 + w(form, "ui") * 0.35 + form.isolation * 0.15 + form.glow * 0.15),
    css: `
    .nums { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0; margin: 22px; }
    .nums div { padding: 16px; border-inline-start: 1px solid var(--taste-line); }
    .nums div:first-child { border: 0; }
    .nums span { display: block; font: 500 10px/1 var(--taste-mono); letter-spacing: .08em; text-transform: uppercase; color: var(--taste-ink-soft); margin-bottom: 10px; }
    .nums b { font: 500 44px/1 var(--taste-display); font-variant-numeric: tabular-nums; letter-spacing: -.03em; }`,
    html: ({ copy }) =>
      `<div class="nums"><div><span>${esc(copy.altMetricLabel)}</span><b>${esc(copy.altMetric)}</b></div><div><span>Level</span><b>87%</b></div><div><span>Today</span><b>+12</b></div></div>`,
  },
  {
    id: "glass-panel",
    family: "surface",
    title: "Frosted glass panel",
    recipe: () => "backdrop blur · translucent fill · 1px light rim over colour",
    score: ({ form }) => clamp01(form.glass * 0.5 + form.gloss * 0.15 + form.gradient * 0.2 + (form.primaryMode === "dark" ? 0.15 : 0.05)),
    css: `
    .glass-stage { margin: 22px; padding: 30px; border-radius: var(--taste-radius-panel); position: relative; overflow: hidden;
      background: radial-gradient(40% 60% at 25% 35%, var(--taste-accent), transparent 70%), radial-gradient(40% 60% at 75% 70%, var(--taste-accent-2, var(--taste-accent)), transparent 70%), var(--taste-ground); }
    .glass-card { padding: 20px; border-radius: var(--taste-radius-panel); background: var(--taste-glass-bg, rgba(255,255,255,.12)); backdrop-filter: var(--taste-glass-blur, blur(18px) saturate(1.4));
      -webkit-backdrop-filter: var(--taste-glass-blur, blur(18px) saturate(1.4)); border: 1px solid rgba(255,255,255,.22); box-shadow: var(--taste-highlight, inset 0 1px 0 rgba(255,255,255,.2)); color: var(--taste-ink); font: 500 13px/1.4 var(--taste-sans); }`,
    html: ({ copy }) => `<div class="glass-stage"><div class="glass-card">${esc(copy.fontBody)}</div></div>`,
  },
  {
    id: "hairline-grid",
    family: "frame",
    title: "Hairline grid",
    recipe: () => "1px rules · modular columns · quiet surfaces",
    score: ({ form }) => clamp01(0.32 + (1 - form.gradient) * 0.1 + (1 - form.gloss) * 0.05),
    css: `
    .hgrid { margin: 22px; display: grid; grid-template-columns: 2fr 1fr 1fr; border: 1px solid var(--taste-line-strong); }
    .hgrid div { padding: 16px; min-block-size: 70px; border-inline-start: 1px solid var(--taste-line); font: 500 11px/1.3 var(--taste-mono); color: var(--taste-ink-soft); }
    .hgrid div:first-child { border: 0; font: 400 20px/1.1 var(--taste-display); color: var(--taste-ink); }`,
    html: ({ copy }) => `<div class="hgrid"><div>${esc(copy.posterLine)}</div><div>Col 02</div><div>Col 03</div></div>`,
  },
];

export interface PickedPrimitive {
  primitive: Primitive;
  score: number;
}

/**
 * Ranks primitives for this board. Scores below `floor` are dropped; at most
 * `perFamily` primitives of a family survive so a pick stays varied. A small
 * slug-seeded jitter separates near-identical boards.
 */
export function rankPrimitives(ctx: PrimitiveContext, options: { floor?: number; perFamily?: number } = {}): PickedPrimitive[] {
  const floor = options.floor ?? 0.3;
  const perFamily = options.perFamily ?? 2;
  const scored = PRIMITIVES.map((primitive) => ({
    primitive,
    score: Number((primitive.score(ctx) + slugJitter(ctx.slug, primitive.id) * 0.04).toFixed(3)),
  }))
    .filter((p) => p.score >= floor)
    .sort((a, b) => b.score - a.score);
  const familyCount = new Map<PrimitiveFamily, number>();
  const out: PickedPrimitive[] = [];
  for (const p of scored) {
    const n = familyCount.get(p.primitive.family) ?? 0;
    if (n >= perFamily) continue;
    familyCount.set(p.primitive.family, n + 1);
    out.push(p);
  }
  return out;
}

/* ----------------------------------------------------------------------------
 * Control sets: chosen by corner model x material model.
 * --------------------------------------------------------------------------*/

export interface ControlSet {
  id: string;
  label: string;
  css: string;
  html: (copy: CopyBank) => string;
}

const BASE_CONTROL_CSS = `
    .wrap { padding: 26px; display: grid; gap: 18px; }
    .row { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
    button, .field { font: 500 13px/1 var(--taste-sans); }
    button { cursor: pointer; border: 0; transition: transform var(--taste-duration-press, 160ms) var(--taste-ease-press, var(--taste-ease)), box-shadow var(--taste-duration) var(--taste-ease), background-color var(--taste-duration) var(--taste-ease), filter var(--taste-duration) var(--taste-ease); }
    button:focus-visible, .field:focus-visible, .switch:focus-visible { outline: 2px solid var(--taste-accent-text, var(--taste-accent)); outline-offset: 3px; }
    .spec { font: 400 10px/1 var(--taste-mono); letter-spacing: .06em; text-transform: uppercase; color: var(--taste-ink-soft); }
    @media (prefers-reduced-motion: reduce) { button { transition: none; } button:hover, button:active { transform: none; } }`;

export const CONTROL_SETS: Record<string, ControlSet> = {
  luminous: {
    id: "luminous",
    label: "Luminous squircle controls",
    css: `${BASE_CONTROL_CSS}${SQUIRCLE_CSS}
    .btn-lum { padding: 13px 20px; color: var(--taste-accent-ink); border-radius: var(--taste-radius);
      background: linear-gradient(180deg, color-mix(in oklch, var(--taste-accent) 75%, #fff), var(--taste-accent));
      box-shadow: var(--taste-highlight, inset 0 1px 0 rgba(255,255,255,.3)), 0 10px 24px -10px color-mix(in oklch, var(--taste-accent) 80%, transparent); }
    .btn-lum:hover { box-shadow: var(--taste-highlight, inset 0 1px 0 rgba(255,255,255,.3)), var(--taste-glow, 0 0 32px -6px var(--taste-accent)); }
    .btn-lum:active { transform: scale(var(--taste-press-scale, .96)); }
    .btn-glass { padding: 13px 20px; border-radius: 999px; color: var(--taste-ink); background: var(--taste-glass-bg, rgba(255,255,255,.1));
      backdrop-filter: var(--taste-glass-blur, blur(14px)); border: 1px solid rgba(255,255,255,.2); box-shadow: var(--taste-highlight, inset 0 1px 0 rgba(255,255,255,.2)); }
    .btn-glass:active { transform: scale(var(--taste-press-scale, .96)); }
    .key { inline-size: 44px; block-size: 44px; display: grid; place-items: center; color: var(--taste-ink); border-radius: var(--taste-radius);
      background: linear-gradient(180deg, color-mix(in oklch, var(--taste-surface) 90%, #fff), var(--taste-surface)); box-shadow: inset 0 1px 0 rgba(255,255,255,.12), 0 3px 0 color-mix(in oklch, var(--taste-ground) 70%, #000), 0 6px 12px rgba(0,0,0,.4); }
    .key:active { transform: translateY(2px); box-shadow: inset 0 1px 0 rgba(255,255,255,.08), 0 1px 0 #000, 0 2px 4px rgba(0,0,0,.4); }
    .switch { inline-size: 52px; block-size: 32px; border-radius: 999px; padding: 3px; background: var(--taste-accent); box-shadow: inset 0 1px 2px rgba(0,0,0,.3); display: inline-flex; justify-content: flex-end; }
    .switch i { inline-size: 26px; block-size: 26px; border-radius: 50%; background: #fff; box-shadow: 0 2px 6px rgba(0,0,0,.35); }
    .field { flex: 1; min-width: 200px; padding: 13px 16px; border-radius: var(--taste-radius); color: var(--taste-ink); background: var(--taste-glass-bg, rgba(255,255,255,.06)); border: 1px solid rgba(255,255,255,.14); }`,
    html: (copy) => `<div class="wrap">
      <div class="row"><button type="button" class="btn-lum">${esc(copy.primaryAction)}</button><button type="button" class="btn-glass">${esc(copy.secondaryAction)}</button><button type="button" class="key sq" aria-label="Key">⌘</button><span class="switch" role="switch" aria-checked="true" tabindex="0"><i></i></span></div>
      <div class="row"><input class="field" type="text" placeholder="${esc(copy.fieldPlaceholder)}" aria-label="${esc(copy.fieldPlaceholder)}"><span class="spec">press · spring</span></div>
    </div>`,
  },
  structural: {
    id: "structural",
    label: "Structural steel controls",
    css: `${BASE_CONTROL_CSS}
    .btn-steel { padding: 13px 20px; border-radius: var(--taste-radius); background: transparent; color: var(--taste-ink);
      border: var(--taste-stroke, 2px) solid var(--taste-stroke-color, var(--taste-ink)); text-transform: var(--taste-label-case, uppercase); letter-spacing: var(--taste-label-tracking, .12em); font-size: 12px; }
    .btn-steel:hover { background: var(--taste-ink); color: var(--taste-ground); }
    .btn-ink { padding: 15px 20px; border-radius: var(--taste-radius); background: var(--taste-ink); color: var(--taste-ground); text-transform: var(--taste-label-case, uppercase); letter-spacing: var(--taste-label-tracking, .12em); font-size: 12px; }
    .btn-ink:hover { background: var(--taste-accent); color: var(--taste-accent-ink); }
    .link { color: var(--taste-ink); background: none; padding: 4px 0; border-bottom: 1px solid currentColor; border-radius: 0; }
    .link:hover { color: var(--taste-accent-text, var(--taste-accent)); }
    .field { flex: 1; min-width: 200px; padding: 13px 14px; border-radius: var(--taste-radius); background: var(--taste-ground); color: var(--taste-ink); border: 1px solid var(--taste-stroke-color, var(--taste-ink)); }`,
    html: (copy) => `<div class="wrap">
      <div class="row"><button type="button" class="btn-ink">${esc(copy.primaryAction)}</button><button type="button" class="btn-steel">${esc(copy.secondaryAction)}</button><button type="button" class="link">${esc(copy.kicker)} →</button></div>
      <div class="row"><input class="field" type="text" placeholder="${esc(copy.fieldPlaceholder)}" aria-label="${esc(copy.fieldPlaceholder)}"><span class="spec">${"0–2px · solid rule"}</span></div>
    </div>`,
  },
  paper: {
    id: "paper",
    label: "Paper and print controls",
    css: `${BASE_CONTROL_CSS}
    .btn-pill { padding: 12px 20px; border-radius: 999px; background: var(--taste-ink); color: var(--taste-ground); }
    .btn-pill:hover { background: var(--taste-accent); color: var(--taste-accent-ink); transform: translateY(-1px); }
    .link { background: none; padding: 2px 0; color: var(--taste-ink); font: italic 400 17px/1.2 var(--taste-display); border-bottom: 1px solid var(--taste-line-strong); border-radius: 0; }
    .link:hover { border-color: var(--taste-accent); }
    .chip { font: 400 10px/1 var(--taste-mono); letter-spacing: .08em; text-transform: uppercase; padding: 7px 10px; border-radius: 999px; border: 1px solid var(--taste-line-strong); color: var(--taste-ink-soft); }
    .field { flex: 1; min-width: 200px; padding: 10px 0; background: transparent; color: var(--taste-ink); border: 0; border-bottom: 1px solid var(--taste-ink); border-radius: 0; font: 400 15px/1.2 var(--taste-display); }`,
    html: (copy) => `<div class="wrap">
      <div class="row"><button type="button" class="btn-pill">${esc(copy.primaryAction)}</button><button type="button" class="link">${esc(copy.secondaryAction)}</button><span class="chip">${esc(copy.kicker)}</span></div>
      <div class="row"><input class="field" type="text" placeholder="${esc(copy.fieldPlaceholder)}" aria-label="${esc(copy.fieldPlaceholder)}"><span class="spec">drift · no spring</span></div>
    </div>`,
  },
  soft: {
    id: "soft",
    label: "Soft tonal controls",
    css: `${BASE_CONTROL_CSS}
    .btn-fill { padding: 12px 18px; border-radius: var(--taste-radius); background: var(--taste-accent); color: var(--taste-accent-ink); box-shadow: var(--taste-shadow, none); }
    .btn-fill:hover { filter: brightness(1.05); transform: translateY(-1px); }
    .btn-fill:active { transform: translateY(0) scale(var(--taste-press-scale, .98)); }
    .btn-tonal { padding: 12px 18px; border-radius: var(--taste-radius); background: color-mix(in oklch, var(--taste-accent) 16%, var(--taste-surface)); color: var(--taste-ink); }
    .seg { display: inline-flex; padding: 3px; border-radius: calc(var(--taste-radius) + 3px); background: var(--taste-surface); border: 1px solid var(--taste-line); }
    .seg button { padding: 8px 12px; border-radius: var(--taste-radius); background: transparent; color: var(--taste-ink-soft); }
    .seg button[aria-pressed="true"] { background: var(--taste-ground); color: var(--taste-ink); box-shadow: var(--taste-shadow, 0 1px 2px rgba(0,0,0,.1)); }
    .field { flex: 1; min-width: 200px; padding: 12px 14px; border-radius: var(--taste-radius); background: var(--taste-surface); color: var(--taste-ink); border: 1px solid var(--taste-line-strong); }`,
    html: (copy) => `<div class="wrap">
      <div class="row"><button type="button" class="btn-fill">${esc(copy.primaryAction)}</button><button type="button" class="btn-tonal">${esc(copy.secondaryAction)}</button><span class="seg"><button type="button" aria-pressed="true">Day</button><button type="button" aria-pressed="false">Week</button></span></div>
      <div class="row"><input class="field" type="text" placeholder="${esc(copy.fieldPlaceholder)}" aria-label="${esc(copy.fieldPlaceholder)}"><span class="spec">lift · tonal</span></div>
    </div>`,
  },
};

export function pickControlSet(form: FormProfile): ControlSet {
  if (form.materialModel === "glossy" || form.materialModel === "glass" || (form.cornerModel === "squircle" && form.gloss > 0.3)) {
    return CONTROL_SETS.luminous;
  }
  if (form.materialModel === "grain" || form.mediumWeights.print >= 0.35) return CONTROL_SETS.paper;
  if (form.cornerModel === "sharp") return CONTROL_SETS.structural;
  return CONTROL_SETS.soft;
}

/* ----------------------------------------------------------------------------
 * Copy bank: per-medium sample language so specimens and scenes read as the
 * board's world rather than one fixed set of sentences. Pin text is never used.
 * --------------------------------------------------------------------------*/

const COPY_BY_MEDIUM: Record<TasteMedium, CopyBank> = {
  render: {
    displaySample: "Light held in glass",
    headlineSample: "A home screen made of objects",
    sectionSample: "Now playing",
    bodySample: "Objects lit from inside, with colour bleeding in from the rim and a quiet field around them.",
    captionSample: "Updated just now",
    primaryAction: "Open",
    secondaryAction: "Customize",
    fieldPlaceholder: "Search apps",
    metricLabel: "Impressions",
    metricValue: "179,498",
    kicker: "Focus",
    italicWord: "lit",
    fontDisplay: "Glow, gloss & glass 0123",
    fontBody: "Rims catch the light while the centre stays calm enough for a glyph.",
    sceneTitle: "Tap to wake the widget",
    sceneBody: "Objects lit from inside, with colour bleeding in from the rim and a quiet field around them.",
    posterLine: "Made of light",
    altMetric: "00:24",
    altMetricLabel: "Focus",
    tileLabels: ["Now playing", "Weather", "Focus"],
  },
  photo: {
    displaySample: "Seen in natural light",
    headlineSample: "Notes from the shoot",
    sectionSample: "Location · 01",
    bodySample: "Natural light, honest materials and framing that leaves room around the subject.",
    captionSample: "Shot on location",
    primaryAction: "View the series",
    secondaryAction: "Details",
    fieldPlaceholder: "Your email",
    metricLabel: "Frames",
    metricValue: "36",
    kicker: "Series",
    italicWord: "slow",
    fontDisplay: "Light, place & material",
    fontBody: "Captions stay plain and precise so the image carries the mood.",
    sceneTitle: "A place worth the detour",
    sceneBody: "Light falls from one side; the frame leaves room for the subject to breathe.",
    posterLine: "Natural light",
    altMetric: "f/2.8",
    altMetricLabel: "Aperture",
    tileLabels: ["Places", "People", "Objects"],
  },
  print: {
    displaySample: "A quiet field of light",
    headlineSample: "Chapter one",
    sectionSample: "Notes on colour",
    bodySample: "Soft gradients, uncoated paper and grain: images set as plates with a generous margin.",
    captionSample: "Edition of 50",
    primaryAction: "Read the essay",
    secondaryAction: "Subscribe",
    fieldPlaceholder: "Leave your address",
    metricLabel: "Plates",
    metricValue: "24",
    kicker: "Journal",
    italicWord: "the",
    fontDisplay: "Plates, margins & grain",
    fontBody: "Set like a printed page: generous margins, one italic word, captions in mono.",
    sceneTitle: "Notes on a quiet field",
    sceneBody: "Soft gradients, uncoated paper and grain: images set as plates with a generous margin.",
    posterLine: "Field notes",
    altMetric: "No. 07",
    altMetricLabel: "Issue",
    tileLabels: ["Essays", "Plates", "Index"],
  },
  illustration: {
    displaySample: "Shapes with a point of view",
    headlineSample: "Drawn with a thick line",
    sectionSample: "Character studies",
    bodySample: "Flat fills, confident silhouettes and a palette that does the talking.",
    captionSample: "Series 03",
    primaryAction: "See the set",
    secondaryAction: "Download",
    fieldPlaceholder: "Name your shape",
    metricLabel: "Colours",
    metricValue: "06",
    kicker: "Studio",
    italicWord: "bold",
    fontDisplay: "Big shapes, bright fills",
    fontBody: "Characters and forms carry the voice; type stays out of their way.",
    sceneTitle: "Made of flat colour",
    sceneBody: "Flat fills, confident silhouettes and a palette that does the talking.",
    posterLine: "Shape language",
    altMetric: "12",
    altMetricLabel: "Characters",
    tileLabels: ["Characters", "Shapes", "Colour"],
  },
  ui: {
    displaySample: "Everything in its place",
    headlineSample: "Find what changed",
    sectionSample: "Recent activity",
    bodySample: "Dense, legible surfaces with clear hierarchy and a single action colour.",
    captionSample: "Synced 2 min ago",
    primaryAction: "Create",
    secondaryAction: "Share",
    fieldPlaceholder: "Search or jump to",
    metricLabel: "Active",
    metricValue: "1,284",
    kicker: "Today",
    italicWord: "clear",
    fontDisplay: "Clear numbers 0123456789",
    fontBody: "Dense, legible surfaces with clear hierarchy and a single action colour.",
    sceneTitle: "Weekly overview",
    sceneBody: "Everything the team needs on one surface, ordered by what changed.",
    posterLine: "Signal over noise",
    altMetric: "98.2%",
    altMetricLabel: "Uptime",
    tileLabels: ["Inbox", "Projects", "Reports"],
  },
  mixed: {
    displaySample: "A collected point of view",
    headlineSample: "Selected references",
    sectionSample: "In the collection",
    bodySample: "Recurring colour, surface and form, gathered from the board into one system.",
    captionSample: "Curated set",
    primaryAction: "Explore",
    secondaryAction: "Save",
    fieldPlaceholder: "Add a note",
    metricLabel: "Pieces",
    metricValue: "16",
    kicker: "Collection",
    italicWord: "collected",
    fontDisplay: "A collected voice 0123",
    fontBody: "Recurring colour, surface and form, gathered from the board into one system.",
    sceneTitle: "Selected references",
    sceneBody: "Recurring colour, surface and form, gathered from the board into one system.",
    posterLine: "Collected",
    altMetric: "03",
    altMetricLabel: "Themes",
    tileLabels: ["Colour", "Form", "Surface"],
  },
};

const ARCHITECTURE_COPY: CopyBank = {
  displaySample: "Daylight on board-formed concrete",
  headlineSample: "Plaster, steel and one red car",
  sectionSample: "Living · 42 m²",
  bodySample: "Board-formed walls, oiled oak and slim steel frames, lit from one side through tall glazing.",
  captionSample: "2400 × 900 · oak, oiled",
  primaryAction: "Book a viewing",
  secondaryAction: "Floor plan",
  fieldPlaceholder: "Your email",
  metricLabel: "Area",
  metricValue: "186 m²",
  kicker: "Project",
  italicWord: "quiet",
  fontDisplay: "Steel, stone & oak 2400",
  fontBody: "Materials are named plainly and measured: the room does the talking.",
  sceneTitle: "A house set into the slope",
  sceneBody: "Board-formed walls, oiled oak and slim steel frames, lit from one side through tall glazing.",
  posterLine: "Room for light",
  altMetric: "3.2 m",
  altMetricLabel: "Ceiling",
  tileLabels: ["Plan", "Section", "Materials"],
};

const ARCHITECTURE_HINT = /\b(?:interiors?|architecture|architectural|house|home|apartment|villa|concrete|room)\b/i;

export function copyBankFor(form: FormProfile, sampledCount: number, name?: string): CopyBank {
  const base =
    form.medium === "photo" && name && ARCHITECTURE_HINT.test(name) ? { ...ARCHITECTURE_COPY } : { ...COPY_BY_MEDIUM[form.medium] };
  if (form.medium === "mixed") base.metricValue = String(sampledCount).padStart(2, "0");
  return base;
}

/* ----------------------------------------------------------------------------
 * Application scenes: one composed UI artifact per medium.
 * --------------------------------------------------------------------------*/

export interface Scene {
  id: string;
  label: string;
  css: string;
  html: (ctx: PrimitiveContext) => string;
}

export const SCENES: Record<TasteMedium, Scene> = {
  render: {
    id: "home-row",
    label: "Home screen row + widget",
    css: `${SQUIRCLE_CSS}
    .home { padding: 28px; display: grid; grid-template-columns: 1fr 1fr; gap: 18px; align-items: center; }
    .apps { display: grid; grid-template-columns: repeat(2, 72px); gap: 18px; justify-content: center; }
    .app { inline-size: 72px; aspect-ratio: 1; position: relative; display: grid; place-items: center;
      background: radial-gradient(120% 80% at 50% -10%, rgba(255,255,255,.25), transparent 55%), linear-gradient(180deg, color-mix(in oklch, var(--h) 60%, #222), color-mix(in oklch, var(--h) 30%, #050507));
      box-shadow: var(--taste-highlight, inset 0 1px 0 rgba(255,255,255,.2)), 0 14px 28px -12px color-mix(in oklch, var(--h) 70%, transparent); }
    .app i { inline-size: 40%; aspect-ratio: 1; border-radius: 30%; background: linear-gradient(160deg, #fff, color-mix(in oklch, var(--h) 40%, #fff)); }
    .widget { aspect-ratio: 1; padding: 20px; display: grid; align-content: space-between; color: #fff;
      background: radial-gradient(closest-side, color-mix(in oklch, var(--taste-accent) 10%, #050507) 34%, color-mix(in oklch, var(--taste-accent) 60%, #050507) 70%, var(--taste-accent));
      box-shadow: inset 0 0 0 1px rgba(255,255,255,.2), var(--taste-shadow-raised, 0 24px 50px -20px rgba(0,0,0,.6)); }
    .widget .lbl { font: 500 10px/1 var(--taste-mono); letter-spacing: .08em; text-transform: uppercase; opacity: .8; }
    .widget .val { font: 500 34px/1 var(--taste-display); font-variant-numeric: tabular-nums; letter-spacing: -.02em; }
    .widget .sub { font: 500 12px/1.2 var(--taste-sans); opacity: .8; }`,
    html: ({ accents, copy }) => `<div class="home">
      <div class="apps">${[0, 1, 2, 3].map((i) => `<div class="app sq" style="--h:${esc(accents[i % accents.length])}"><i></i></div>`).join("")}</div>
      <div class="widget sq"><span class="lbl">${esc(copy.metricLabel)}</span><span class="val">${esc(copy.metricValue)}</span><span class="sub">${esc(copy.captionSample)}</span></div>
    </div>`,
  },
  photo: {
    id: "project-sheet",
    label: "Project sheet",
    css: `
    .sheet { padding: 26px; display: grid; grid-template-columns: 1.3fr 1fr; gap: 22px; }
    .frame { aspect-ratio: 4 / 5; border: var(--taste-stroke, 2px) solid var(--taste-stroke-color, var(--taste-ink));
      background: linear-gradient(90deg, transparent calc(50% - 1px), var(--taste-stroke-color, var(--taste-ink)) 0 calc(50% + 1px), transparent 0),
        linear-gradient(180deg, transparent calc(28% - 1px), var(--taste-stroke-color, var(--taste-ink)) 0 calc(28% + 1px), transparent 0),
        linear-gradient(100deg, color-mix(in oklch, var(--taste-ground) 70%, #fff), color-mix(in oklch, var(--taste-accent) 22%, var(--taste-surface))); }
    .info { display: grid; align-content: space-between; gap: 16px; }
    .info h3 { margin: 0; font: 300 30px/1.02 var(--taste-display); letter-spacing: var(--taste-tracking-display, -0.01em); }
    .spec-list { margin: 0; padding: 0; list-style: none; border-top: 1px solid var(--taste-line-strong); }
    .spec-list li { display: flex; justify-content: space-between; padding: 9px 0; border-bottom: 1px solid var(--taste-line); font: 400 11px/1 var(--taste-mono); color: var(--taste-ink-soft); }
    .cta { justify-self: start; padding: 12px 18px; border-radius: var(--taste-radius); border: var(--taste-stroke, 2px) solid var(--taste-ink); background: transparent; color: var(--taste-ink);
      font: 500 11px/1 var(--taste-sans); letter-spacing: var(--taste-label-tracking, .12em); text-transform: var(--taste-label-case, uppercase); cursor: pointer; transition: background-color var(--taste-duration) var(--taste-ease), color var(--taste-duration) var(--taste-ease); }
    .cta:hover { background: var(--taste-ink); color: var(--taste-ground); }
    .cta:focus-visible { outline: 2px solid var(--taste-accent-text, var(--taste-accent)); outline-offset: 3px; }`,
    html: ({ copy }) => `<div class="sheet">
      <div class="frame" role="img" aria-label="Framed project view"></div>
      <div class="info">
        <div><div class="spec">${esc(copy.kicker)} · 01</div><h3>${esc(copy.sceneTitle)}</h3></div>
        <ul class="spec-list"><li><span>${esc(copy.sectionSample.split(" · ")[0] ?? "Area")}</span><span>${esc(copy.metricValue)}</span></li><li><span>Material</span><span>${esc(copy.captionSample)}</span></li><li><span>Light</span><span>South · west</span></li></ul>
        <button type="button" class="cta">${esc(copy.primaryAction)}</button>
      </div>
    </div>`,
  },
  print: {
    id: "article-opener",
    label: "Article opener",
    css: `${GRAIN_OVERLAY_CSS}
    .opener { padding: 26px; display: grid; gap: 18px; }
    .lead { block-size: 200px; border-radius: 2px; position: relative; overflow: hidden; isolation: isolate;
      background: var(--taste-gradient, radial-gradient(50% 60% at 35% 45%, var(--taste-accent), transparent 70%), var(--taste-surface)); }
    .opener h3 { margin: 0; font: 300 36px/1.02 var(--taste-display); letter-spacing: var(--taste-tracking-display, -0.01em); }
    .opener h3 em { font-style: italic; }
    .byline { display: flex; justify-content: space-between; align-items: center; font: 400 10px/1 var(--taste-mono); letter-spacing: .08em; text-transform: uppercase; color: var(--taste-ink-soft); }
    .read { background: none; border: 0; border-bottom: 1px solid var(--taste-ink); padding: 2px 0; font: italic 400 16px/1.2 var(--taste-display); color: var(--taste-ink); cursor: pointer; }
    .read:focus-visible { outline: 2px solid var(--taste-accent-text, var(--taste-accent)); outline-offset: 3px; }`,
    html: ({ copy }) => `<div class="opener">
      <div class="lead grain" role="img" aria-label="Grain gradient plate"></div>
      <h3>${esc(copy.sceneTitle.split(" ").slice(0, 2).join(" "))} <em>${esc(copy.italicWord)}</em> ${esc(copy.sceneTitle.split(" ").slice(2).join(" "))}</h3>
      <div class="byline"><span>${esc(copy.kicker)} · ${esc(copy.captionSample)}</span><button type="button" class="read">${esc(copy.primaryAction)} →</button></div>
    </div>`,
  },
  illustration: {
    id: "poster-card",
    label: "Poster card",
    css: `
    .pcard { margin: 26px; display: grid; grid-template-columns: 1fr 1fr; border-radius: var(--taste-radius-panel); overflow: hidden; background: var(--taste-surface); }
    .pcard .art { min-block-size: 220px; background: radial-gradient(circle at 30% 35%, var(--a1) 0 22%, transparent 23%), linear-gradient(var(--a2), var(--a2)) 60% 70% / 45% 40% no-repeat, var(--a3); }
    .pcard .txt { padding: 22px; display: grid; align-content: space-between; gap: 12px; }
    .pcard h3 { margin: 0; font: 700 28px/1 var(--taste-display); letter-spacing: -.02em; }
    .pcard p { margin: 0; color: var(--taste-ink-soft); font: 400 13px/1.45 var(--taste-sans); }
    .pcard button { justify-self: start; padding: 11px 16px; border-radius: var(--taste-radius); border: 0; background: var(--taste-ink); color: var(--taste-ground); font: 600 13px/1 var(--taste-sans); cursor: pointer; }
    .pcard button:focus-visible { outline: 2px solid var(--taste-accent-text, var(--taste-accent)); outline-offset: 3px; }`,
    html: ({ accents, copy }) => `<div class="pcard">
      <div class="art" style="--a1:${esc(accents[0])};--a2:${esc(accents[1] ?? accents[0])};--a3:${esc(accents[2] ?? accents[0])}"></div>
      <div class="txt"><h3>${esc(copy.sceneTitle)}</h3><p>${esc(copy.sceneBody)}</p><button type="button">${esc(copy.primaryAction)}</button></div>
    </div>`,
  },
  ui: {
    id: "dashboard-card",
    label: "Dashboard card",
    css: `
    .dash { margin: 26px; padding: 22px; display: grid; gap: 16px; background: var(--taste-surface); border-radius: var(--taste-radius-panel); border: 1px solid var(--taste-line); box-shadow: var(--taste-shadow, none); }
    .dash .top { display: flex; justify-content: space-between; align-items: center; }
    .dash h3 { margin: 0; font: 600 18px/1.2 var(--taste-display); }
    .dash .kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
    .dash .kpi { padding: 12px; border-radius: var(--taste-radius); background: var(--taste-ground); }
    .dash .kpi span { display: block; font: 500 10px/1 var(--taste-mono); color: var(--taste-ink-soft); text-transform: uppercase; letter-spacing: .06em; margin-bottom: 8px; }
    .dash .kpi b { font: 600 22px/1 var(--taste-display); font-variant-numeric: tabular-nums; }
    .dash .bar { block-size: 8px; border-radius: 999px; background: var(--taste-line); overflow: hidden; }
    .dash .bar i { display: block; block-size: 100%; inline-size: 64%; background: var(--taste-accent); }`,
    html: ({ copy }) => `<div class="dash">
      <div class="top"><h3>${esc(copy.sceneTitle)}</h3><span class="spec">${esc(copy.captionSample)}</span></div>
      <div class="kpis"><div class="kpi"><span>${esc(copy.metricLabel)}</span><b>${esc(copy.metricValue)}</b></div><div class="kpi"><span>Done</span><b>64%</b></div><div class="kpi"><span>Open</span><b>18</b></div></div>
      <div class="bar"><i></i></div>
    </div>`,
  },
  mixed: {
    id: "editorial-card",
    label: "Editorial card",
    css: `
    .ecard { margin: 26px; padding: 24px; display: grid; gap: 14px; background: var(--taste-surface); border-radius: var(--taste-radius-panel); box-shadow: var(--taste-shadow, none); border: 1px solid var(--taste-line); }
    .ecard .lead { block-size: 150px; border-radius: var(--taste-radius); background: var(--taste-gradient, linear-gradient(120deg, var(--taste-accent), var(--taste-surface))); }
    .ecard h3 { margin: 0; font: 500 24px/1.1 var(--taste-display); letter-spacing: var(--taste-tracking-display, -0.02em); }
    .ecard p { margin: 0; color: var(--taste-ink-soft); font: 400 13px/1.5 var(--taste-sans); }
    .ecard button { justify-self: start; padding: 11px 16px; border-radius: var(--taste-radius); border: 0; background: var(--taste-accent); color: var(--taste-accent-ink); font: 500 13px/1 var(--taste-sans); cursor: pointer; }
    .ecard button:focus-visible { outline: 2px solid var(--taste-accent-text, var(--taste-accent)); outline-offset: 3px; }`,
    html: ({ copy }) => `<div class="ecard"><div class="lead"></div><h3>${esc(copy.sceneTitle)}</h3><p>${esc(copy.sceneBody)}</p><button type="button">${esc(copy.primaryAction)}</button></div>`,
  },
};
