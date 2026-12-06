import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  ParsedCanvasPiece,
  ParsedTasteCanvas,
  PaletteSwatch,
  SynthesizedDesignSystem,
  VisualDigest,
  VisualSignals,
} from "../types.js";
import { synthesizeDesignSystem } from "./synthesizer.js";
import { writeJsonAtomic } from "./store.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ASSETS_EXTRACT_TASTE_DIR = resolve(__dirname, "../../assets/extract-taste");

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function safeCommentText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/--/g, "—")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r?\n/g, " ")
    .trim();
}

function fallbackSignals(digest: VisualDigest): VisualSignals {
  return (
    digest.signals ?? {
      contrastSpread: 0.45,
      shadowRatio: 0.2,
      highlightRatio: 0.25,
      edgeDensity: 0.25,
      negativeSpaceRatio: 0.55,
      gridLinearity: 0.55,
      textureEnergy: 0.2,
      densityClass: "balanced",
      geometryClass: "balanced",
    }
  );
}

function resolveSystem(digest: VisualDigest): {
  signals: VisualSignals;
  ds: SynthesizedDesignSystem;
} {
  const signals = fallbackSignals(digest);
  const ds = digest.designSystem ?? synthesizeDesignSystem(digest, signals);
  return { signals, ds };
}

function buildSignatureInnerHtml(
  digest: VisualDigest,
  signals: VisualSignals,
  ds: SynthesizedDesignSystem,
): string {
  const accent = ds.tokens["--taste-accent"] ?? "#3b82f6";
  const surface = ds.tokens["--taste-surface"] ?? "#f4f4f5";
  const ground = ds.tokens["--taste-ground"] ?? "#fafaf9";
  const calmPct = Math.round(signals.negativeSpaceRatio * 100);
  const gridPct = Math.round(signals.gridLinearity * 100);

  if (signals.geometryClass === "architectural") {
    return `
  <div class="sig-arch">
    <div class="mullion-frame">
      <div class="mullion-cell light-wash">
        <span class="mono-tag">01 · ${escapeHtml(ds.archetype)}</span>
        <div class="sig-title">${escapeHtml(digest.name)}</div>
        <p class="sig-sub">Orthogonal ${gridPct}% axis structure · ${calmPct}% negative space · ${digest.warmth} daylight balance</p>
      </div>
      <div class="mullion-cell accent-panel">
        <div class="beam"></div>
        <div class="beam-meta">
          <span>L ${digest.avgLuminance}</span>
          <span>C ${digest.avgChroma}</span>
          <span>R ${ds.geometry.controlRadiusPx}px</span>
        </div>
      </div>
      <div class="mullion-footer">
        <span>${escapeHtml(ds.fonts.display.family)} · ${escapeHtml(ds.fonts.body.family)}</span>
        <span class="dot" style="background:${escapeHtml(accent)}"></span>
      </div>
    </div>
  </div>`;
  }

  if (signals.geometryClass === "organic") {
    return `
  <div class="sig-org" style="background:radial-gradient(circle at 80% 20%, ${escapeHtml(accent)}26, transparent 55%), ${escapeHtml(ground)}">
    <div class="org-card" style="background:${escapeHtml(surface)}">
      <span class="mono-tag">${escapeHtml(ds.archetype)}</span>
      <div class="sig-title">${escapeHtml(digest.name)}</div>
      <p class="sig-sub">Soft contour radii (${ds.geometry.panelRadiusPx}px), ${digest.warmth} tonal diffusion, and calm ${calmPct}% breathing room.</p>
      <div class="org-pills">
        <span class="pill" style="background:${escapeHtml(accent)};color:${escapeHtml(ds.tokens["--taste-accent-ink"] ?? "#fff")}">Accent Field</span>
        <span class="pill-ghost">Texture ${Math.round(signals.textureEnergy * 100)}%</span>
      </div>
    </div>
  </div>`;
  }

  return `
  <div class="sig-edit">
    <div class="edit-left">
      <span class="mono-tag">${escapeHtml(ds.archetype)}</span>
      <div class="sig-title">${escapeHtml(digest.name)}</div>
      <p class="sig-sub">${escapeHtml(ds.feels)}</p>
    </div>
    <div class="edit-right" style="background:${escapeHtml(surface)}">
      <div class="swatch-stack">
        ${digest.palette
          .slice(0, 4)
          .map(
            (s: PaletteSwatch) =>
              `<div class="stack-row"><i style="background:${escapeHtml(s.hex)}"></i><span>${escapeHtml(s.roleHint)}</span><b>${s.share}%</b></div>`,
          )
          .join("")}
      </div>
    </div>
  </div>`;
}

function buildStarterCanvasHtml(digest: VisualDigest, sheetWidth: number, sheetHeight: number): string {
  const isDark = digest.polarity === "dark";
  const { signals, ds } = resolveSystem(digest);

  const canvasVars = isDark
    ? "--canvas: #141414; --canvas-ink: #8a8a8a; --canvas-ink-strong: #ededed; --canvas-panel: rgba(28,28,28,.92); --canvas-line: rgba(255,255,255,.1);"
    : "--canvas: #e9e9ec; --canvas-ink: #6e6e73;";

  const rootTokenDecls = Object.entries(ds.tokens)
    .map(([k, v]) => `    ${k}: ${v};`)
    .join("\n");

  const paletteBands = digest.palette
    .map(
      (s) =>
        `<div style="flex:${Math.max(1, s.share)};background:${escapeHtml(s.hex)}" title="${escapeHtml(s.hex)} (${s.share}%)"></div>`,
    )
    .join("");

  const paletteKeys = digest.palette
    .map(
      (s) =>
        `<div><i style="background:${escapeHtml(s.hex)}"></i>${escapeHtml(s.hex)}<div class="role">${escapeHtml(s.roleHint)} · ${s.share}% · oklch(${s.oklch.l} ${s.oklch.c} ${s.oklch.h})</div></div>`,
    )
    .join("\n      ");

  const fontSpecimens = [
    { key: "display", label: "Display", varName: "--taste-display", spec: ds.fonts.display },
    { key: "body", label: "Body UI", varName: "--taste-sans", spec: ds.fonts.body },
    { key: "mono", label: "Mono Spec", varName: "--taste-mono", spec: ds.fonts.mono },
  ]
    .map(
      (f) => `
    <div class="font-card">
      <div class="font-meta"><span>${f.label}</span><span>${escapeHtml(f.spec.family)} · ${f.spec.weights.join("/")}</span></div>
      <div class="font-aa" style="font-family:var(${f.varName});font-weight:${f.spec.weights[0]}">Aa Bb Cc 0123456789</div>
      <div class="font-role">${escapeHtml(f.spec.role)}</div>
    </div>`,
    )
    .join("");

  const typeScaleRows = ds.typeScale
    .map((step) => {
      const varName =
        step.family === "display"
          ? "--taste-display"
          : step.family === "mono"
            ? "--taste-mono"
            : "--taste-sans";
      return `
    <div class="ts-row">
      <div class="ts-label">${escapeHtml(step.role)} · ${step.weight} · ${step.sizePx}/${step.lineHeightPx} · ${escapeHtml(step.tracking)}</div>
      <div style="font-family:var(${varName});font-weight:${step.weight};font-size:${step.sizePx}px;line-height:${step.lineHeightPx}px;letter-spacing:${escapeHtml(step.tracking)}">${escapeHtml(step.sample)}</div>
    </div>`;
    })
    .join("");

  const rulesBlock = ds.rules
    .map((r, i) => (i === 0 ? `Rules:    - ${safeCommentText(r)}` : `          - ${safeCommentText(r)}`))
    .join("\n");

  const texturePct = Math.round(signals.textureEnergy * 100);
  const contrastPct = Math.round(signals.contrastSpread * 100);
  const calmPct = Math.round(signals.negativeSpaceRatio * 100);
  const gridPct = Math.round(signals.gridLinearity * 100);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Taste · ${escapeHtml(digest.name)}</title>
<link rel="stylesheet" href="${escapeHtml(ds.googleFontsUrl)}">
<style>
  /* The canvas around the pieces, never the pieces themselves. */
  :root { ${canvasVars} }
  /* Synthesized taste values from ${digest.sampledCount} pins (${escapeHtml(ds.archetype)}). */
  :root {
${rootTokenDecls}
  }
</style>
<script src="canvas.js"></script>
</head>
<body>
<!--
TASTE · ${safeCommentText(digest.name)}
Status:   starter (auto-synthesized 8-piece canvas from ${digest.sampledCount} pins; customize or remove Status line to lock edits)
Source:   ${safeCommentText(digest.sourceUrl)} · captured ${digest.fetchedAt.slice(0, 10)} (source.jpg is the reference: not committed, remove it before sharing)
Feels:    ${safeCommentText(ds.feels)}
${rulesBlock}
Swaps:    ${safeCommentText(ds.swaps)}
Avoid:    ${safeCommentText(ds.avoid.join("; "))}
-->

<template id="source" data-name="Source · ${escapeHtml(digest.name)} (${digest.sampledCount} pins)" data-w="720">
  <style>
    :host { display: block; background: var(--taste-ground); color: var(--taste-ink); font: 12px/1.4 var(--taste-sans); }
    figure { margin: 0; padding: 16px; }
    img { display: block; width: 100%; height: auto; border-radius: var(--taste-radius); outline: 1px solid var(--taste-line); }
    figcaption { margin-top: 10px; color: var(--taste-ink-soft); font-family: var(--taste-mono); font-size: 11px; }
  </style>
  <figure>
    <img src="source.jpg" width="${sheetWidth}" height="${sheetHeight}" alt="Stitched Pinterest moodboard for ${escapeHtml(digest.name)}">
    <figcaption>${escapeHtml(digest.name)} · ${digest.sampledCount} sampled pins (${digest.pinCount} total) · ${sheetWidth}×${sheetHeight}px</figcaption>
  </figure>
</template>

<template id="palette" data-name="Palette · measured OKLCH shares" data-w="640">
  <style>
    :host { display: block; background: var(--taste-ground); color: var(--taste-ink); font: 13px/18px var(--taste-sans); }
    .wrap { padding: 28px; }
    .strip { display: flex; height: 112px; border-radius: var(--taste-radius-panel); overflow: hidden; outline: 1px solid var(--taste-line); }
    .keys { display: grid; grid-template-columns: repeat(auto-fill, minmax(156px, 1fr)); gap: 14px 16px; margin-top: 20px; }
    .keys i { display: block; width: 14px; height: 14px; border-radius: 3px; margin-bottom: 8px; outline: 1px solid var(--taste-line); }
    .role { color: var(--taste-ink-soft); font-size: 11px; font-family: var(--taste-mono); }
  </style>
  <div class="wrap">
    <div class="strip">${paletteBands}</div>
    <div class="keys">
      ${paletteKeys}
    </div>
  </div>
</template>

<template id="fonts" data-name="Fonts · ${escapeHtml(ds.fonts.display.family)} & ${escapeHtml(ds.fonts.body.family)}" data-w="580">
  <style>
    :host { display: block; background: var(--taste-ground); color: var(--taste-ink); font: 13px/1.4 var(--taste-sans); }
    .wrap { padding: 24px; display: grid; gap: 16px; }
    .font-card { padding: 16px; background: var(--taste-surface); border: 1px solid var(--taste-line); border-radius: var(--taste-radius-panel); }
    .font-meta { display: flex; justify-content: space-between; font-family: var(--taste-mono); font-size: 11px; color: var(--taste-ink-soft); margin-bottom: 8px; }
    .font-aa { font-size: 26px; line-height: 1.2; letter-spacing: -0.02em; }
    .font-role { margin-top: 6px; font-size: 12px; color: var(--taste-ink-soft); }
  </style>
  <div class="wrap">${fontSpecimens}</div>
</template>

<template id="type-scale" data-name="Type scale · 6 measured roles" data-w="640">
  <style>
    :host { display: block; background: var(--taste-ground); color: var(--taste-ink); font: 14px/1.4 var(--taste-sans); }
    .wrap { padding: 28px; display: grid; gap: 18px; }
    .ts-row { padding-bottom: 14px; border-bottom: 1px solid var(--taste-line); }
    .ts-row:last-child { border-bottom: 0; padding-bottom: 0; }
    .ts-label { font-family: var(--taste-mono); font-size: 11px; color: var(--taste-ink-soft); margin-bottom: 6px; }
  </style>
  <div class="wrap">${typeScaleRows}</div>
</template>

<template id="signature" data-name="Signature · ${escapeHtml(ds.archetype)}" data-w="720">
  <style>
    :host { display: block; background: var(--taste-ground); color: var(--taste-ink); font: 14px/1.45 var(--taste-sans); }
    .mono-tag { display: inline-block; font-family: var(--taste-mono); font-size: 11px; letter-spacing: 0.04em; text-transform: uppercase; color: var(--taste-ink-soft); }
    .sig-title { font-family: var(--taste-display); font-size: 32px; line-height: 1.08; letter-spacing: -0.025em; margin: 10px 0 8px; }
    .sig-sub { margin: 0; color: var(--taste-ink-soft); max-width: 44ch; font-size: 13px; }
    .sig-arch { padding: 24px; }
    .mullion-frame { border: 1px solid var(--taste-line-strong); border-radius: var(--taste-radius); display: grid; grid-template-columns: 1.4fr 1fr; overflow: hidden; background: var(--taste-surface); }
    .mullion-cell { padding: 22px; }
    .light-wash { border-right: 1px solid var(--taste-line-strong); background: linear-gradient(145deg, var(--taste-surface), var(--taste-ground)); }
    .accent-panel { display: flex; flex-direction: column; justify-content: space-between; background: linear-gradient(180deg, transparent, rgba(0,0,0,0.03)); }
    .beam { height: 74px; border-radius: var(--taste-radius); border: 1px solid var(--taste-line); background: linear-gradient(90deg, var(--taste-accent), transparent); opacity: 0.85; }
    .beam-meta { display: flex; justify-content: space-between; font-family: var(--taste-mono); font-size: 11px; color: var(--taste-ink-soft); padding-top: 14px; }
    .mullion-footer { grid-column: 1 / -1; border-top: 1px solid var(--taste-line-strong); padding: 10px 22px; display: flex; align-items: center; justify-content: space-between; font-family: var(--taste-mono); font-size: 11px; color: var(--taste-ink-soft); }
    .dot { width: 10px; height: 10px; border-radius: 999px; display: inline-block; }
    .sig-org { padding: 28px; }
    .org-card { padding: 28px; border-radius: var(--taste-radius-panel); border: 1px solid var(--taste-line); }
    .org-pills { display: flex; gap: 10px; margin-top: 18px; align-items: center; }
    .pill { padding: 7px 14px; border-radius: var(--taste-radius); font-size: 12px; font-weight: 500; }
    .pill-ghost { padding: 7px 14px; border-radius: var(--taste-radius); border: 1px solid var(--taste-line-strong); font-family: var(--taste-mono); font-size: 11px; color: var(--taste-ink-soft); }
    .sig-edit { padding: 26px; display: grid; grid-template-columns: 1.3fr 1fr; gap: 20px; align-items: stretch; }
    .edit-right { padding: 18px; border: 1px solid var(--taste-line); border-radius: var(--taste-radius-panel); }
    .swatch-stack { display: grid; gap: 10px; }
    .stack-row { display: grid; grid-template-columns: 18px 1fr auto; gap: 10px; align-items: center; font-family: var(--taste-mono); font-size: 11px; }
    .stack-row i { width: 18px; height: 18px; border-radius: 3px; outline: 1px solid var(--taste-line); }
  </style>
  ${buildSignatureInnerHtml(digest, signals, ds)}
</template>

<template id="surfaces" data-name="Surfaces · geometry, contrast & texture" data-w="640">
  <style>
    :host { display: block; background: var(--taste-ground); color: var(--taste-ink); font: 13px/1.4 var(--taste-sans); }
    .grid { padding: 24px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }
    .tile { padding: 16px; min-height: 92px; display: flex; flex-direction: column; justify-content: space-between; border-radius: var(--taste-radius-panel); border: 1px solid var(--taste-line); }
    .t-ground { background: var(--taste-ground); }
    .t-surface { background: var(--taste-surface); }
    .t-accent { background: var(--taste-accent); color: var(--taste-accent-ink); border-color: transparent; }
    .t-hairline { background: repeating-linear-gradient(90deg, transparent, transparent 15px, var(--taste-line) 15px, var(--taste-line) 16px), var(--taste-surface); }
    .t-title { font-weight: 600; font-size: 13px; }
    .t-spec { font-family: var(--taste-mono); font-size: 11px; opacity: 0.78; }
  </style>
  <div class="grid">
    <div class="tile t-ground"><span class="t-title">Ground</span><span class="t-spec">${escapeHtml(ds.tokens["--taste-ground"])}</span></div>
    <div class="tile t-surface"><span class="t-title">Elevated Surface</span><span class="t-spec">R ${ds.geometry.panelRadiusPx}px · 1px line</span></div>
    <div class="tile t-accent"><span class="t-title">Accent Action</span><span class="t-spec">${escapeHtml(ds.tokens["--taste-accent"])}</span></div>
    <div class="tile t-hairline"><span class="t-title">Grid Rhythm</span><span class="t-spec">${gridPct}% linear · ${ds.geometry.spacingUnitPx}px</span></div>
    <div class="tile t-surface"><span class="t-title">Negative Space</span><span class="t-spec">${calmPct}% calm · ${escapeHtml(signals.densityClass)}</span></div>
    <div class="tile t-surface"><span class="t-title">Texture / Contrast</span><span class="t-spec">T ${texturePct}% · Spread ${contrastPct}%</span></div>
  </div>
</template>

<template id="controls" data-name="Controls · interactive states & motion" data-w="600">
  <style>
    :host { display: block; background: var(--taste-ground); color: var(--taste-ink); font: 13px/1.4 var(--taste-sans); }
    .wrap { padding: 26px; display: grid; gap: 18px; }
    .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    button { font: 500 13px/1 var(--taste-sans); padding: 10px 16px; border-radius: var(--taste-radius); border: 1px solid transparent; cursor: pointer; transition: transform var(--taste-duration) var(--taste-ease), opacity var(--taste-duration) var(--taste-ease), border-color var(--taste-duration) var(--taste-ease); }
    .btn-primary { background: var(--taste-accent); color: var(--taste-accent-ink); }
    .btn-primary:hover { opacity: 0.9; transform: translateY(-1px); }
    .btn-primary:active { transform: translateY(0); }
    .btn-secondary { background: var(--taste-surface); color: var(--taste-ink); border-color: var(--taste-line-strong); }
    .btn-secondary:hover { border-color: var(--taste-ink); }
    .btn-ghost { background: transparent; color: var(--taste-ink); border-color: var(--taste-line); }
    button:focus-visible, input:focus-visible { outline: 2px solid var(--taste-accent); outline-offset: 2px; }
    .field { flex: 1; min-width: 180px; padding: 9px 12px; border-radius: var(--taste-radius); border: 1px solid var(--taste-line-strong); background: var(--taste-surface); color: var(--taste-ink); font: 13px/1.3 var(--taste-sans); }
    .tag { font-family: var(--taste-mono); font-size: 11px; padding: 5px 9px; border-radius: var(--taste-radius); background: var(--taste-surface); border: 1px solid var(--taste-line); color: var(--taste-ink-soft); }
    @media (prefers-reduced-motion: reduce) { button { transition: none; } button:hover { transform: none; } }
  </style>
  <div class="wrap">
    <div class="row">
      <button type="button" class="btn-primary">Primary Action</button>
      <button type="button" class="btn-secondary">Secondary</button>
      <button type="button" class="btn-ghost">Outline</button>
      <span class="tag">${ds.geometry.motionDurationMs}ms · R${ds.geometry.controlRadiusPx}</span>
    </div>
    <div class="row">
      <input class="field" type="text" value="Measured input token" aria-label="Measured input token">
      <span class="tag">${escapeHtml(signals.geometryClass)}</span>
    </div>
  </div>
</template>

<template id="application" data-name="Application · ${escapeHtml(ds.archetype)} UI card" data-w="580">
  <style>
    :host { display: block; background: var(--taste-ground); color: var(--taste-ink); font: 14px/1.5 var(--taste-sans); }
    .stage { padding: 26px; }
    .card { background: var(--taste-surface); border: 1px solid var(--taste-line-strong); border-radius: var(--taste-radius-panel); padding: 22px; display: grid; gap: 16px; }
    .top { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
    .kicker { font-family: var(--taste-mono); font-size: 11px; letter-spacing: 0.04em; text-transform: uppercase; color: var(--taste-ink-soft); }
    .badge { font-family: var(--taste-mono); font-size: 11px; padding: 3px 8px; border-radius: var(--taste-radius); border: 1px solid var(--taste-line-strong); color: var(--taste-ink); }
    h3 { margin: 0; font-family: var(--taste-display); font-size: 24px; line-height: 1.12; letter-spacing: -0.02em; font-weight: ${ds.fonts.display.weights[0]}; }
    p { margin: 0; color: var(--taste-ink-soft); font-size: 13px; }
    .metrics { display: grid; grid-template-columns: repeat(3, 1fr); border-top: 1px solid var(--taste-line); border-bottom: 1px solid var(--taste-line); }
    .m { padding: 12px 10px; border-right: 1px solid var(--taste-line); }
    .m:last-child { border-right: 0; }
    .m b { display: block; font-family: var(--taste-display); font-size: 18px; font-weight: 600; }
    .m span { font-family: var(--taste-mono); font-size: 11px; color: var(--taste-ink-soft); }
    .foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
    .cta { font: 500 13px/1 var(--taste-sans); padding: 10px 16px; border: 0; border-radius: var(--taste-radius); background: var(--taste-accent); color: var(--taste-accent-ink); cursor: pointer; transition: opacity var(--taste-duration) var(--taste-ease); }
    .cta:hover { opacity: 0.9; }
    .cta:focus-visible { outline: 2px solid var(--taste-accent); outline-offset: 2px; }
    .foot-note { font-family: var(--taste-mono); font-size: 11px; color: var(--taste-ink-soft); }
    @media (prefers-reduced-motion: reduce) { .cta { transition: none; } }
  </style>
  <div class="stage">
    <div class="card">
      <div class="top">
        <span class="kicker">Applied System · ${escapeHtml(digest.polarity)}</span>
        <span class="badge">${escapeHtml(signals.geometryClass)}</span>
      </div>
      <div>
        <h3>Built from ${escapeHtml(digest.name)}</h3>
        <p>Every surface, radius, font pairing, and contrast ratio lifts directly from the active taste tokens.</p>
      </div>
      <div class="metrics">
        <div class="m"><b>${calmPct}%</b><span>negative space</span></div>
        <div class="m"><b>${gridPct}%</b><span>grid alignment</span></div>
        <div class="m"><b>${ds.geometry.controlRadiusPx}px</b><span>control radius</span></div>
      </div>
      <div class="foot">
        <span class="foot-note">${escapeHtml(ds.fonts.display.family)} + ${escapeHtml(ds.fonts.body.family)}</span>
        <button type="button" class="cta">Launch Preview</button>
      </div>
    </div>
  </div>
</template>
</body>
</html>
`;
}

export interface WriteCanvasOptions {
  force?: boolean;
  sheetBuffer?: Buffer;
  sheetWidth?: number;
  sheetHeight?: number;
}

function buildEmptyStarterCanvasHtml(digest: VisualDigest): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Taste · ${escapeHtml(digest.name)}</title>
<style>
  :root { --canvas: #e9e9ec; --canvas-ink: #6e6e73; }
  :root {
    --taste-ground: #fafaf9;
    --taste-surface: #f0efec;
    --taste-ink: #141413;
    --taste-ink-soft: #6b6b68;
    --taste-line: rgba(0,0,0,.10);
    --taste-accent: #3b82f6;
    --taste-sans: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    --taste-radius: 8px;
    --taste-ease: cubic-bezier(.2,.8,.2,1);
  }
</style>
<script src="canvas.js"></script>
</head>
<body>
<!--
TASTE · ${safeCommentText(digest.name)}
Status:   starter (0 pins yet — add pins on Pinterest and pintaste will auto-sync live)
Source:   ${safeCommentText(digest.sourceUrl)} · captured ${digest.fetchedAt.slice(0, 10)}
Feels:    Waiting for pins — save references to this Pinterest board and pintaste will extract its visual palette and moodboard automatically
Rules:    - Add pins to ${safeCommentText(digest.sourceUrl)} to generate source.jpg and measured palette shares
Avoid:    Unmeasured generic defaults
-->

<template id="source" data-name="Source · ${escapeHtml(digest.name)} (waiting for pins)" data-w="560">
  <style>
    :host { display: block; background: var(--taste-ground); color: var(--taste-ink); font: 14px/1.5 var(--taste-sans); }
    .empty { padding: 32px; border-radius: 8px; }
    .meta { color: var(--taste-ink-soft); font-size: 13px; margin-top: 8px; }
  </style>
  <div class="empty">
    <strong>${escapeHtml(digest.name)}</strong> has 0 public pins yet.
    <div class="meta">Save pins to this board on Pinterest — <code>pintaste</code> watches and auto-syncs live when an agent reads it.</div>
  </div>
</template>
</body>
</html>
`;
}

export function writeTasteCanvasDirectory(
  tasteDir: string,
  digest: VisualDigest,
  options: WriteCanvasOptions,
): { canvasPath: string; createdStarter: boolean } {
  mkdirSync(tasteDir, { recursive: true });

  if (options.sheetBuffer) {
    writeFileSync(join(tasteDir, "source.jpg"), options.sheetBuffer);
  }
  writeJsonAtomic(join(tasteDir, "digest.json"), digest);
  writeFileSync(join(tasteDir, ".gitignore"), "source.*\n.pins/\n.check/\n");

  const srcCanvasJs = join(ASSETS_EXTRACT_TASTE_DIR, "canvas.js");
  if (existsSync(srcCanvasJs)) {
    copyFileSync(srcCanvasJs, join(tasteDir, "canvas.js"));
  }

  const canvasPath = join(tasteDir, "index.html");
  const shouldWriteHtml = options.force || !existsSync(canvasPath);
  if (shouldWriteHtml) {
    const html =
      options.sheetBuffer && options.sheetWidth && options.sheetHeight
        ? buildStarterCanvasHtml(digest, options.sheetWidth, options.sheetHeight)
        : buildEmptyStarterCanvasHtml(digest);
    writeFileSync(canvasPath, html, "utf8");
  }

  return { canvasPath, createdStarter: shouldWriteHtml };
}

function stripCssComments(css: string): string {
  let out = "";
  let i = 0;
  while (i < css.length) {
    const start = css.indexOf("/*", i);
    if (start === -1) {
      out += css.slice(i);
      break;
    }
    out += css.slice(i, start);
    const end = css.indexOf("*/", start + 2);
    if (end === -1) break;
    i = end + 2;
  }
  return out;
}

function extractRootBlocks(css: string): string[] {
  const cleaned = stripCssComments(css);
  const blocks: string[] = [];
  let searchFrom = 0;
  while (searchFrom < cleaned.length) {
    const idx = cleaned.indexOf(":root", searchFrom);
    if (idx === -1) break;
    const openBrace = cleaned.indexOf("{", idx + 5);
    if (openBrace === -1) break;
    const between = cleaned.slice(idx + 5, openBrace).trim();
    if (between.length > 0 && !/^[,.\w\s:()-]+$/.test(between)) {
      searchFrom = idx + 5;
      continue;
    }
    const closeBrace = cleaned.indexOf("}", openBrace + 1);
    if (closeBrace === -1) break;
    blocks.push(cleaned.slice(openBrace + 1, closeBrace));
    searchFrom = closeBrace + 1;
  }
  return blocks;
}

export function parseTasteCanvas(htmlPath: string): ParsedTasteCanvas | null {
  if (!existsSync(htmlPath)) return null;
  const html = readFileSync(htmlPath, "utf8");

  const titleStart = html.search(/<title[^>]*>/i);
  let title = "Taste Canvas";
  if (titleStart !== -1) {
    const gt = html.indexOf(">", titleStart);
    const titleEnd = gt !== -1 ? html.indexOf("</title>", gt + 1) : -1;
    if (gt !== -1 && titleEnd !== -1) {
      title = decodeHtmlEntities(html.slice(gt + 1, titleEnd).trim());
    }
  }

  const rootVars: Record<string, string> = {};
  let styleCursor = 0;
  while (styleCursor < html.length) {
    const sIdx = html.slice(styleCursor).search(/<style\b[^>]*>/i);
    if (sIdx === -1) break;
    const tagStart = styleCursor + sIdx;
    const gt = html.indexOf(">", tagStart);
    if (gt === -1) break;
    const closeIdx = html.toLowerCase().indexOf("</style>", gt + 1);
    if (closeIdx === -1) break;
    const css = html.slice(gt + 1, closeIdx);
    for (const block of extractRootBlocks(css)) {
      const decls = block.matchAll(/(--[a-zA-Z0-9_-]+)\s*:\s*([^;{}]+)(?:;|$)/g);
      for (const d of decls) {
        const name = d[1].trim();
        const val = d[2].trim();
        if (val && !name.startsWith("--canvas")) {
          rootVars[name] = val;
        }
      }
    }
    styleCursor = closeIdx + 8;
  }

  let source: string | undefined;
  let feels: string | undefined;
  let swaps: string | undefined;
  let avoid: string | undefined;
  let isStarter = false;
  const rules: string[] = [];

  let commentCursor = 0;
  while (commentCursor < html.length) {
    const start = html.indexOf("<!--", commentCursor);
    if (start === -1) break;
    const end = html.indexOf("-->", start + 4);
    if (end === -1) break;
    const body = html.slice(start + 4, end);
    commentCursor = end + 3;
    if (!/TASTE\s*·/i.test(body) && !/Feels:/i.test(body)) continue;
    if (/Status:\s*starter/i.test(body)) isStarter = true;

    const lines = body.split(/\r?\n/);
    let currentSection: string | null = null;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      const kv = line.match(/^(Source|Feels|Rules|Swaps|Avoid|Status)\s*:\s*(.*)$/i);
      if (kv) {
        currentSection = kv[1].toLowerCase();
        const value = decodeHtmlEntities(kv[2].trim());
        if (currentSection === "source" && value) source = value;
        else if (currentSection === "feels" && value) feels = value;
        else if (currentSection === "swaps" && value) swaps = value;
        else if (currentSection === "avoid" && value) avoid = value;
        else if (currentSection === "rules" && value) {
          rules.push(value.replace(/^-\s*/, ""));
        }
      } else if (currentSection === "rules" && line.startsWith("-")) {
        rules.push(decodeHtmlEntities(line).replace(/^-\s*/, ""));
      }
    }
    break;
  }

  const pieces: ParsedCanvasPiece[] = [];
  const tplMatches = html.matchAll(/<template\b([^>]*)>/gi);
  for (const tm of tplMatches) {
    const attrs = tm[1];
    const idMatch = attrs.match(/\bid=(?:"([^"]*)"|'([^']*)')/i);
    const id = idMatch ? (idMatch[1] ?? idMatch[2] ?? "") : "";
    const nameMatch = attrs.match(/\bdata-name=(?:"([^"]*)"|'([^']*)')/i);
    const name = decodeHtmlEntities(nameMatch ? (nameMatch[1] ?? nameMatch[2] ?? "") : "");
    const wRaw = attrs.match(/\bdata-w=(?:"(\d+)"|'(\d+)')/i);
    const hRaw = attrs.match(/\bdata-h=(?:"(\d+)"|'(\d+)')/i);
    const wStr = wRaw ? (wRaw[1] ?? wRaw[2]) : undefined;
    const hStr = hRaw ? (hRaw[1] ?? hRaw[2]) : undefined;
    if (id || name) {
      pieces.push({
        id,
        name,
        width: wStr ? Number(wStr) : undefined,
        height: hStr ? Number(hStr) : undefined,
      });
    }
  }

  const status: ParsedTasteCanvas["status"] =
    isStarter || pieces.length === 0 ? "starter" : "refined";

  return {
    path: htmlPath,
    title,
    status,
    source,
    feels,
    rules,
    swaps,
    avoid,
    rootVars,
    pieces,
  };
}
