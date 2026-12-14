import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  ParsedCanvasPiece,
  ParsedTasteCanvas,
  SynthesizedDesignSystem,
  VisualDigest,
  VisualSignals,
} from "../types.js";
import {
  copyBankFor,
  pickControlSet,
  PRIMITIVES,
  rankPrimitives,
  SCENES,
  type PickedPrimitive,
  type PrimitiveContext,
} from "./primitives.js";
import { buildFormProfile } from "./profile.js";
import { synthesizeDesignSystem } from "./synthesizer.js";
import { applyCommentOverrides } from "./comments.js";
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

function pieceShell(extraCss: string): string {
  return `:host { display: block; background: var(--taste-ground); color: var(--taste-ink); font: 14px/1.45 var(--taste-sans); }
    .cap { display: flex; justify-content: space-between; gap: 12px; padding: 0 24px 18px; font: 400 10px/1.3 var(--taste-mono); letter-spacing: .06em; text-transform: uppercase; color: var(--taste-ink-soft); }
    .cap b { font-weight: 500; color: var(--taste-ink); }
    .spec { font: 400 10px/1 var(--taste-mono); letter-spacing: .06em; text-transform: uppercase; color: var(--taste-ink-soft); }
    ${extraCss}
    @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }`;
}

function primitiveCaption(index: number, picked: PickedPrimitive, ctx: PrimitiveContext): string {
  return `<div class="cap"><span><b>${String(index).padStart(2, "0")} · ${escapeHtml(picked.primitive.title)}</b> · ${escapeHtml(picked.primitive.recipe(ctx))}</span><span>fit ${Math.round(picked.score * 100)}</span></div>`;
}

function buildStarterCanvasHtml(digest: VisualDigest, sheetWidth: number, sheetHeight: number): string {
  const { signals, ds } = resolveSystem(digest);
  const form = ds.form ?? buildFormProfile({ signals, polarity: digest.polarity, avgLuminance: digest.avgLuminance, name: digest.name });
  const isDark = form.primaryMode === "dark";

  const canvasVars = isDark
    ? "--canvas: #141414; --canvas-ink: #8a8a8a; --canvas-ink-strong: #ededed; --canvas-panel: rgba(28,28,28,.92); --canvas-line: rgba(255,255,255,.1);"
    : "--canvas: #e9e9ec; --canvas-ink: #6e6e73;";

  const rootTokenDecls = Object.entries(ds.tokens)
    .map(([k, v]) => `    ${k}: ${v};`)
    .join("\n");

  const accentHexes = [
    ds.tokens["--taste-accent"],
    ds.tokens["--taste-accent-2"],
    ds.tokens["--taste-accent-3"],
    ds.tokens["--taste-accent-4"],
    ds.tokens["--taste-accent-5"],
  ].filter((v): v is string => Boolean(v));
  const copy = copyBankFor(form, digest.sampledCount, digest.name);
  const ctx: PrimitiveContext = {
    name: digest.name,
    slug: digest.slug,
    form,
    accents: accentHexes.length > 0 ? accentHexes : [ds.tokens["--taste-ink"] ?? "#111111"],
    copy,
  };
  const ranked = rankPrimitives(ctx);
  const hero =
    ranked.find((p) => p.primitive.family === "surface" || p.primitive.family === "light") ??
    ranked[0] ?? { primitive: PRIMITIVES[PRIMITIVES.length - 1], score: 0.3 };
  const rest = ranked.filter((p) => p !== hero);
  const signatureSupport = rest.slice(0, 1);
  const materialPicks = rest.slice(1, 4);
  const usedForCss = [hero, ...signatureSupport, ...materialPicks];
  const cssFor = (list: PickedPrimitive[]) => [...new Set(list.map((p) => p.primitive.css))].join("\n");
  const controlSet = pickControlSet(form);
  const scene = SCENES[form.medium];

  /* Palette: neutrals by area, accents by recurrence, gradients as ramps. */
  const neutrals = digest.palette.filter((s) => s.roleHint !== "accent");
  const paletteBands = neutrals
    .map(
      (s) =>
        `<div style="flex:${Math.max(1, s.share)};background:${escapeHtml(s.hex)}" title="${escapeHtml(s.hex)} (${s.share}%)"></div>`,
    )
    .join("");
  const neutralKeys = neutrals
    .map(
      (s) =>
        `<div><i style="background:${escapeHtml(s.hex)}"></i>${escapeHtml(s.hex)}<div class="role">${escapeHtml(s.roleHint)} · ${s.share}% · oklch(${s.oklch.l} ${s.oklch.c} ${s.oklch.h})</div></div>`,
    )
    .join("\n      ");
  const accentRows = (digest.accents ?? []).length
    ? (digest.accents ?? [])
        .map(
          (a) =>
            `<div class="acc"><i style="background:${escapeHtml(a.hex)}"></i><span>${escapeHtml(a.hex)}</span><span class="role">${escapeHtml(a.hueFamily)} · in ${Math.round(a.pinCoverage * 100)}% of pins · C ${a.oklch.c}</span></div>`,
        )
        .join("")
    : `<div class="role">No recurring accent hue: emphasis comes from ink, weight and scale.</div>`;
  const gradientRows = (digest.gradients ?? [])
    .map(
      (g) =>
        `<div class="ramp"><i style="background:linear-gradient(90deg, ${g.stops.map(escapeHtml).join(", ")})"></i><span class="role">${escapeHtml(g.kind)} · ${g.recurrence} pin${g.recurrence === 1 ? "" : "s"}</span></div>`,
    )
    .join("");

  const fontSpecimens = [
    { label: "Display", varName: "--taste-display", spec: ds.fonts.display, sample: copy.fontDisplay, size: 30 },
    { label: "Body UI", varName: "--taste-sans", spec: ds.fonts.body, sample: copy.fontBody, size: 15 },
    { label: "Mono label", varName: "--taste-mono", spec: ds.fonts.mono, sample: `${copy.metricLabel} ${copy.metricValue} · ${copy.captionSample}`, size: 13 },
  ]
    .map(
      (f) => `
    <div class="font-card">
      <div class="font-meta"><span>${f.label}</span><span>${escapeHtml(f.spec.family)} · ${f.spec.weights.join("/")}</span></div>
      <div class="font-aa" style="font-family:var(${f.varName});font-weight:${f.spec.weights[0]};font-size:${f.size}px">${escapeHtml(f.sample)}</div>
      <div class="font-role">${escapeHtml(f.spec.role)}</div>
    </div>`,
    )
    .join("");
  const fontWhy = ds.typography?.rationale
    ? `<p class="why">${escapeHtml(ds.typography.rationale)}</p><p class="alts">Alternates · display ${escapeHtml(ds.typography.alternates.display.join(", "))} · body ${escapeHtml(ds.typography.alternates.body.join(", "))}</p>`
    : "";

  const typeScaleRows = ds.typeScale
    .map((step) => {
      const varName = step.family === "display" ? "--taste-display" : step.family === "mono" ? "--taste-mono" : "--taste-sans";
      const transform = step.role === "label" ? "text-transform:var(--taste-label-case, none);" : "";
      return `
    <div class="ts-row">
      <div class="ts-label">${escapeHtml(step.role)} · ${step.weight} · ${step.sizePx}/${step.lineHeightPx} · ${escapeHtml(step.tracking)}</div>
      <div style="font-family:var(${varName});font-weight:${step.weight};font-size:${step.sizePx}px;line-height:${step.lineHeightPx}px;letter-spacing:${escapeHtml(step.tracking)};${transform}">${escapeHtml(step.sample)}</div>
    </div>`;
    })
    .join("");

  const rulesBlock = ds.rules
    .map((r, i) => (i === 0 ? `Rules:    - ${safeCommentText(r)}` : `          - ${safeCommentText(r)}`))
    .join("\n");

  const materialTokens = [
    "--taste-shadow",
    "--taste-shadow-raised",
    "--taste-highlight",
    "--taste-glow",
    "--taste-rim",
    "--taste-gradient",
    "--taste-glass-bg",
    "--taste-grain-opacity",
    "--taste-stroke",
  ]
    .filter((k) => ds.tokens[k] && ds.tokens[k] !== "none")
    .map((k) => `<li><span>${escapeHtml(k)}</span><span>${escapeHtml(ds.tokens[k].length > 56 ? ds.tokens[k].slice(0, 54) + "…" : ds.tokens[k])}</span></li>`)
    .join("");

  const evidenceRows = form.evidence.map((e) => `<li>${escapeHtml(e)}</li>`).join("");
  const scaleName = ds.typeScale.length ? `${ds.typeScale[0].sizePx}px display` : "";

  const alternatePiece =
    ds.tokens["--taste-ground-alt"] && ds.tokens["--taste-ink-alt"]
      ? `
<template id="alternate" data-name="Alternate · ${form.primaryMode === "dark" ? "light" : "dark"} mode" data-w="600">
  <style>
    ${pieceShell(controlSet.css)}
    :host { --taste-ground: var(--taste-ground-alt); --taste-ink: var(--taste-ink-alt); --taste-surface: color-mix(in oklch, var(--taste-ground-alt) 94%, var(--taste-ink-alt));
      --taste-ink-soft: color-mix(in oklch, var(--taste-ink-alt) 65%, var(--taste-ground-alt)); --taste-line: color-mix(in oklch, var(--taste-ink-alt) 12%, transparent); --taste-line-strong: color-mix(in oklch, var(--taste-ink-alt) 24%, transparent); }
  </style>
  ${controlSet.html(copy)}
  <div class="cap"><span><b>Second mode</b> · the board splits between ${escapeHtml(form.primaryMode)} and ${form.primaryMode === "dark" ? "light" : "dark"} pins</span><span>${escapeHtml(ds.tokens["--taste-ground-alt"])}</span></div>
</template>
`
      : "";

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
Status:   starter (auto-synthesized canvas from ${digest.sampledCount} pins; customize or remove Status line to lock edits)
Source:   ${safeCommentText(digest.sourceUrl)} · captured ${digest.fetchedAt.slice(0, 10)} (source.jpg is the reference: not committed, remove it before sharing)
Reading:  ${safeCommentText(form.evidence.join("; "))}
Feels:    ${safeCommentText(ds.feels)}
${rulesBlock}
Swaps:    ${safeCommentText(ds.swaps)}
Avoid:    ${safeCommentText(ds.avoid.join("; "))}
-->

<template id="source" data-name="Source · ${escapeHtml(digest.name)} (${digest.sampledCount} pins)" data-w="720">
  <style>
    :host { display: block; background: var(--taste-ground); color: var(--taste-ink); font: 12px/1.4 var(--taste-sans); }
    figure { margin: 0; padding: 16px; }
    img { display: block; width: 100%; height: auto; border-radius: min(var(--taste-radius-panel), 12px); outline: 1px solid var(--taste-line); }
    figcaption { margin-top: 10px; color: var(--taste-ink-soft); font-family: var(--taste-mono); font-size: 11px; }
  </style>
  <figure>
    <img src="source.jpg" width="${sheetWidth}" height="${sheetHeight}" alt="Stitched Pinterest moodboard for ${escapeHtml(digest.name)}">
    <figcaption>${escapeHtml(digest.name)} · ${digest.sampledCount} sampled pins (${digest.pinCount} total) · ${sheetWidth}×${sheetHeight}px</figcaption>
  </figure>
</template>

<template id="palette" data-name="Palette · ${escapeHtml(digest.harmony ?? "measured")} · ${(digest.accents ?? []).length} accents" data-w="640">
  <style>
    :host { display: block; background: var(--taste-ground); color: var(--taste-ink); font: 13px/18px var(--taste-sans); }
    .wrap { padding: 28px; display: grid; gap: 18px; }
    .strip { display: flex; height: 84px; border-radius: min(var(--taste-radius-panel), 16px); overflow: hidden; outline: 1px solid var(--taste-line); }
    .keys { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px 16px; }
    .keys i { display: block; width: 14px; height: 14px; border-radius: 3px; margin-bottom: 8px; outline: 1px solid var(--taste-line); }
    .role { color: var(--taste-ink-soft); font-size: 11px; font-family: var(--taste-mono); }
    h4 { margin: 4px 0 0; font: 500 10px/1 var(--taste-mono); letter-spacing: .08em; text-transform: uppercase; color: var(--taste-ink-soft); }
    .acc, .ramp { display: grid; grid-template-columns: 28px 70px 1fr; gap: 10px; align-items: center; font-family: var(--taste-mono); font-size: 11px; }
    .ramp { grid-template-columns: 1fr 140px; }
    .acc i { width: 28px; height: 28px; border-radius: 50%; box-shadow: 0 0 18px -4px currentColor; }
    .ramp i { height: 22px; border-radius: 999px; }
    .list { display: grid; gap: 8px; }
  </style>
  <div class="wrap">
    <div class="strip">${paletteBands}</div>
    <div class="keys">
      ${neutralKeys}
    </div>
    <h4>Accents · ranked by recurrence and chroma, not area</h4>
    <div class="list">${accentRows}</div>
    ${gradientRows ? `<h4>Observed gradients</h4><div class="list">${gradientRows}</div>` : ""}
  </div>
</template>

<template id="fonts" data-name="Fonts · ${escapeHtml(ds.fonts.display.family)} & ${escapeHtml(ds.fonts.body.family)}" data-w="580">
  <style>
    ${pieceShell("")}
    :host { font: 13px/1.4 var(--taste-sans); }
    .wrap { padding: 24px; display: grid; gap: 14px; }
    .font-card { padding: 16px; background: var(--taste-surface); border: 1px solid var(--taste-line); border-radius: min(var(--taste-radius-panel), 20px); }
    .font-meta { display: flex; justify-content: space-between; font-family: var(--taste-mono); font-size: 11px; color: var(--taste-ink-soft); margin-bottom: 8px; }
    .font-aa { line-height: 1.2; letter-spacing: -0.01em; }
    .font-role, .why, .alts { margin: 6px 0 0; font-size: 12px; color: var(--taste-ink-soft); }
    .alts { font-family: var(--taste-mono); font-size: 10px; }
  </style>
  <div class="wrap">${fontSpecimens}${fontWhy}</div>
</template>

<template id="type-scale" data-name="Type scale · ratio ${escapeHtml(ds.tokens["--taste-type-ratio"] ?? "")} · ${escapeHtml(scaleName)}" data-w="640">
  <style>
    :host { display: block; background: var(--taste-ground); color: var(--taste-ink); font: 14px/1.4 var(--taste-sans); }
    .wrap { padding: 28px; display: grid; gap: 18px; }
    .ts-row { padding-bottom: 14px; border-bottom: 1px solid var(--taste-line); }
    .ts-row:last-child { border-bottom: 0; padding-bottom: 0; }
    .ts-label { font-family: var(--taste-mono); font-size: 11px; color: var(--taste-ink-soft); margin-bottom: 6px; }
  </style>
  <div class="wrap">${typeScaleRows}</div>
</template>

<template id="signature" data-name="Signature · ${escapeHtml(hero.primitive.title)}" data-w="720">
  <style>
    ${pieceShell(cssFor([hero, ...signatureSupport]))}
  </style>
  ${hero.primitive.html(ctx)}
  ${primitiveCaption(1, hero, ctx)}
  ${signatureSupport.map((p, i) => `${p.primitive.html(ctx)}\n  ${primitiveCaption(i + 2, p, ctx)}`).join("\n  ")}
</template>

<template id="surfaces" data-name="Materials · ${escapeHtml(form.materialModel)} ${escapeHtml(form.cornerModel)} · ${escapeHtml(form.depthModel)} depth" data-w="640">
  <style>
    ${pieceShell(cssFor(materialPicks))}
    .tokens { list-style: none; margin: 0 24px 24px; padding: 0; border-top: 1px solid var(--taste-line); }
    .tokens li { display: flex; justify-content: space-between; gap: 16px; padding: 8px 0; border-bottom: 1px solid var(--taste-line); font: 400 10px/1.3 var(--taste-mono); color: var(--taste-ink-soft); }
    .tokens li span:first-child { color: var(--taste-ink); }
  </style>
  ${materialPicks.map((p, i) => `${p.primitive.html(ctx)}\n  ${primitiveCaption(i + 1, p, ctx)}`).join("\n  ")}
  <ul class="tokens">${materialTokens}</ul>
</template>

<template id="controls" data-name="Controls · ${escapeHtml(controlSet.label)}" data-w="600">
  <style>
    ${pieceShell(controlSet.css)}
  </style>
  ${controlSet.html(copy)}
</template>

<template id="application" data-name="Application · ${escapeHtml(scene.label)}" data-w="620">
  <style>
    ${pieceShell(scene.css)}
  </style>
  ${scene.html(ctx)}
</template>
${alternatePiece}
<template id="reading" data-name="Reading · what was measured" data-w="560">
  <style>
    ${pieceShell("")}
    .wrap { padding: 24px; }
    h4 { margin: 0 0 6px; font: 500 18px/1.2 var(--taste-display); }
    p { margin: 0 0 14px; color: var(--taste-ink-soft); font-size: 13px; }
    ul { margin: 0; padding: 0; list-style: none; border-top: 1px solid var(--taste-line); }
    li { padding: 9px 0; border-bottom: 1px solid var(--taste-line); font: 400 11px/1.4 var(--taste-mono); color: var(--taste-ink-soft); }
  </style>
  <div class="wrap">
    <h4>${escapeHtml(ds.archetype)}</h4>
    <p>${escapeHtml(ds.feels)}</p>
    <ul>${evidenceRows}</ul>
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
  // Edits people made through comments survive a rebuilt digest (and so a rebuilt starter canvas).
  applyCommentOverrides(tasteDir, digest);
  writeJsonAtomic(join(tasteDir, "digest.json"), digest);
  writeFileSync(join(tasteDir, ".gitignore"), "source.*\n.pins/\n.check/\n.history/\n.activity.json\n");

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
