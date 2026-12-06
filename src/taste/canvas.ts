import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ParsedCanvasPiece, ParsedTasteCanvas, PaletteSwatch, VisualDigest } from "../types.js";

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

function safeCommentText(value: string): string {
  return value.replace(/--/g, "—").replace(/\r?\n/g, " ").trim();
}

function pickToken(
  palette: PaletteSwatch[],
  role: PaletteSwatch["roleHint"],
  fallback: string,
): string {
  return palette.find((s) => s.roleHint === role)?.hex ?? fallback;
}

function buildStarterCanvasHtml(digest: VisualDigest, sheetWidth: number, sheetHeight: number): string {
  const isDark = digest.polarity === "dark";
  const ground = pickToken(digest.palette, "ground", isDark ? "#121214" : "#fafaf9");
  const surface = pickToken(digest.palette, "surface", isDark ? "#1c1c20" : "#f0efec");
  const ink = pickToken(digest.palette, "ink", isDark ? "#ededed" : "#141413");
  const inkSoft = pickToken(digest.palette, "muted", isDark ? "#a1a1aa" : "#6b6b68");
  const accent = pickToken(digest.palette, "accent", "#3b82f6");
  const line = isDark ? "rgba(255,255,255,.10)" : "rgba(0,0,0,.10)";

  const canvasVars = isDark
    ? "--canvas: #141414; --canvas-ink: #8a8a8a; --canvas-ink-strong: #ededed; --canvas-panel: rgba(28,28,28,.92); --canvas-line: rgba(255,255,255,.1);"
    : "--canvas: #e9e9ec; --canvas-ink: #6e6e73;";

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

  const paletteLine = digest.palette
    .slice(0, 4)
    .map((s) => `${s.hex} (${s.roleHint} ${s.share}%)`)
    .join(", ");

  const feelsLine = `${digest.polarity} polarity, ${digest.warmth} temperature, avg luminance ${digest.avgLuminance}, avg chroma ${digest.avgChroma} (starter — refine with extract-taste)`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Taste · ${escapeHtml(digest.name)}</title>
<style>
  /* The canvas around the pieces, never the pieces themselves. */
  :root { ${canvasVars} }
  /* The taste's values, named by role. Starter values measured from ${digest.sampledCount} pins; refine via extract-taste. */
  :root {
    --taste-ground: ${escapeHtml(ground)};
    --taste-surface: ${escapeHtml(surface)};
    --taste-ink: ${escapeHtml(ink)};
    --taste-ink-soft: ${escapeHtml(inkSoft)};
    --taste-line: ${line};
    --taste-accent: ${escapeHtml(accent)};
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
Status:   starter (inspect source.jpg with extract-taste skill to refine typography, signature, elements, and application pieces)
Source:   ${safeCommentText(digest.sourceUrl)} · captured ${digest.fetchedAt.slice(0, 10)} (source.jpg is the reference: not committed, remove it before sharing)
Feels:    ${safeCommentText(feelsLine)}
Rules:    - Measured palette shares across ${digest.sampledCount} pins: ${safeCommentText(paletteLine)}
          - Polarity ${digest.polarity} (luminance ${digest.avgLuminance}), ${digest.warmth} temperature (chroma ${digest.avgChroma})
          - Aspect mix across sampled pins: ${digest.aspectProfile.portrait} portrait, ${digest.aspectProfile.square} square, ${digest.aspectProfile.landscape} landscape
Swaps:    Pending visual typography inspection via extract-taste
Avoid:    Unmeasured generic defaults; breaking ${digest.polarity} ground contrast
-->

<template id="source" data-name="Source · ${escapeHtml(digest.name)} (${digest.sampledCount} pins)" data-w="720">
  <style>
    :host { display: block; background: var(--taste-ground); color: var(--taste-ink); font: 12px/1.4 var(--taste-sans); }
    figure { margin: 0; padding: 16px; }
    img { display: block; width: 100%; height: auto; border-radius: 6px; outline: 1px solid var(--taste-line); }
    figcaption { margin-top: 10px; color: var(--taste-ink-soft); }
  </style>
  <figure>
    <img src="source.jpg" width="${sheetWidth}" height="${sheetHeight}" alt="Stitched Pinterest moodboard for ${escapeHtml(digest.name)}">
    <figcaption>${escapeHtml(digest.name)} · ${digest.sampledCount} sampled pins (${digest.pinCount} total) · ${sheetWidth}×${sheetHeight}px</figcaption>
  </figure>
</template>

<template id="palette" data-name="Palette · measured from ${digest.sampledCount} pins" data-w="640">
  <style>
    :host { display: block; background: var(--taste-ground); color: var(--taste-ink); font: 13px/18px var(--taste-sans); }
    .wrap { padding: 28px; }
    .strip { display: flex; height: 120px; border-radius: 10px; overflow: hidden; outline: 1px solid var(--taste-line); }
    .keys { display: grid; grid-template-columns: repeat(auto-fill, minmax(156px, 1fr)); gap: 14px 16px; margin-top: 20px; }
    .keys i { display: block; width: 14px; height: 14px; border-radius: 4px; margin-bottom: 8px; outline: 1px solid var(--taste-line); }
    .role { color: var(--taste-ink-soft); font-size: 12px; }
  </style>
  <div class="wrap">
    <div class="strip">${paletteBands}</div>
    <div class="keys">
      ${paletteKeys}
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

  // Refresh reference moodboard when present, plus digest, gitignore, and canvas runtime
  if (options.sheetBuffer) {
    writeFileSync(join(tasteDir, "source.jpg"), options.sheetBuffer);
  }
  writeFileSync(join(tasteDir, "digest.json"), JSON.stringify(digest, null, 2));
  writeFileSync(join(tasteDir, ".gitignore"), "source.*\n.pins/\n");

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

export function parseTasteCanvas(htmlPath: string): ParsedTasteCanvas | null {
  if (!existsSync(htmlPath)) return null;
  const html = readFileSync(htmlPath, "utf8");

  const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].trim() : "Taste Canvas";

  // Extract :root blocks excluding the outer --canvas helper block
  const rootVars: Record<string, string> = {};
  const styleBlocks = html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi);
  for (const styleMatch of styleBlocks) {
    const css = styleMatch[1];
    const rootMatches = css.matchAll(/:root\s*\{([\s\S]*?)\}/g);
    for (const r of rootMatches) {
      const decls = r[1].matchAll(/(--[a-zA-Z0-9_-]+)\s*:\s*([^;]+);/g);
      for (const d of decls) {
        const name = d[1].trim();
        const val = d[2].trim();
        if (!name.startsWith("--canvas")) {
          rootVars[name] = val;
        }
      }
    }
  }

  // Parse the TASTE header comment
  let source: string | undefined;
  let feels: string | undefined;
  let swaps: string | undefined;
  let avoid: string | undefined;
  let isStarter = false;
  const rules: string[] = [];

  const commentMatches = html.matchAll(/<!--([\s\S]*?)-->/g);
  for (const cm of commentMatches) {
    const body = cm[1];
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
        const value = kv[2].trim();
        if (currentSection === "source" && value) source = value;
        else if (currentSection === "feels" && value) feels = value;
        else if (currentSection === "swaps" && value) swaps = value;
        else if (currentSection === "avoid" && value) avoid = value;
        else if (currentSection === "rules" && value) {
          rules.push(value.replace(/^-\s*/, ""));
        }
      } else if (currentSection === "rules" && line.startsWith("-")) {
        rules.push(line.replace(/^-\s*/, ""));
      }
    }
    break;
  }

  const pieces: ParsedCanvasPiece[] = [];
  const tplMatches = html.matchAll(/<template\b([^>]*)>/gi);
  for (const tm of tplMatches) {
    const attrs = tm[1];
    const id = attrs.match(/\bid=["']([^"']+)["']/i)?.[1] ?? "";
    const name = attrs.match(/\bdata-name=["']([^"']+)["']/i)?.[1] ?? "";
    const wRaw = attrs.match(/\bdata-w=["'](\d+)["']/i)?.[1];
    const hRaw = attrs.match(/\bdata-h=["'](\d+)["']/i)?.[1];
    if (id || name) {
      pieces.push({
        id,
        name,
        width: wRaw ? Number(wRaw) : undefined,
        height: hRaw ? Number(hRaw) : undefined,
      });
    }
  }

  const hasSignature = pieces.some((p) => /^signature\b/i.test(p.name) || p.id === "signature");
  const status: ParsedTasteCanvas["status"] =
    !isStarter && (hasSignature || pieces.length >= 4) ? "refined" : "starter";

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
