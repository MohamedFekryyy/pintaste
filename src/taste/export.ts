import type { PintasteConfig } from "../config.js";
import type { FetchImpl, RefreshMode, SynthesizedDesignSystem, VisualDigest } from "../types.js";
import { ensureFreshCollection } from "./live.js";
import { synthesizeDesignSystem } from "./synthesizer.js";

export type ExportFormat = "css" | "tailwind" | "tokens";

export interface ExportTasteOptions {
  config: PintasteConfig;
  projectDir?: string;
  format: ExportFormat;
  refresh?: RefreshMode;
  fetchImpl?: FetchImpl;
}

export interface ExportTasteResult {
  slug: string;
  format: ExportFormat;
  content: string;
}

function safeCssComment(value: string): string {
  return value.replace(/\*\//g, "* /").replace(/\r?\n/g, " ").trim();
}

function extractLeadingFontName(stack: string | undefined, fallback: string): string {
  if (!stack) return fallback;
  const first = stack.split(",")[0]?.trim().replace(/^["']|["']$/g, "");
  return first || fallback;
}

function isCompleteDesignSystem(ds: SynthesizedDesignSystem | undefined): ds is SynthesizedDesignSystem {
  return Boolean(
    ds &&
      ds.tokens &&
      ds.fonts?.display?.family &&
      ds.fonts?.body?.family &&
      ds.fonts?.mono?.family &&
      Array.isArray(ds.typeScale) &&
      Array.isArray(ds.rules) &&
      Array.isArray(ds.avoid) &&
      ds.googleFontsUrl,
  );
}

function resolveVarsAndRules(digest: VisualDigest, rootVars: Record<string, string>) {
  const ds = isCompleteDesignSystem(digest.designSystem)
    ? digest.designSystem
    : synthesizeDesignSystem(
        digest,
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
        },
      );

  const mergedVars: Record<string, string> = {
    ...ds.tokens,
    ...rootVars,
  };
  return { ds, mergedVars };
}

export async function exportTasteTokens(
  slugOrUrl: string | undefined,
  options: ExportTasteOptions,
): Promise<ExportTasteResult> {
  const fresh = await ensureFreshCollection(slugOrUrl, {
    config: options.config,
    projectDir: options.projectDir,
    refresh: options.refresh ?? "cache",
    fetchImpl: options.fetchImpl,
  });

  if (
    !fresh.digest ||
    !Array.isArray(fresh.digest.palette) ||
    !Array.isArray(fresh.digest.pins) ||
    typeof fresh.digest.name !== "string"
  ) {
    throw new Error(
      `Digest for collection "${fresh.slug}" is missing or corrupted. Re-sync with \`pintaste sync\`.`,
    );
  }

  const { ds, mergedVars } = resolveVarsAndRules(fresh.digest, fresh.canvas?.rootVars ?? {});
  const feels = fresh.canvas?.feels ?? ds.feels;
  const rules = fresh.canvas?.rules.length ? fresh.canvas.rules : ds.rules;
  const avoid = fresh.canvas?.avoid ?? ds.avoid.join("; ");

  if (options.format === "css") {
    const varsLines = Object.entries(mergedVars)
      .map(([k, v]) => `  ${k}: ${v};`)
      .join("\n");
    const content = `/*
 * pintaste export — ${safeCssComment(fresh.digest.name)} (${safeCssComment(fresh.slug)})
 * Feels: ${safeCssComment(feels)}
 * Rules:
${rules.map((r) => ` *   - ${safeCssComment(r)}`).join("\n")}
 * Avoid: ${safeCssComment(avoid)}
 */
@import url("${ds.googleFontsUrl}");

:root {
${varsLines}
}

.taste-surface {
  background-color: var(--taste-ground);
  color: var(--taste-ink);
  font-family: var(--taste-sans);
}

.taste-card {
  background-color: var(--taste-surface);
  border: 1px solid var(--taste-line-strong);
  border-radius: var(--taste-radius-panel);
  padding: var(--taste-space);
}

.taste-heading {
  font-family: var(--taste-display);
  letter-spacing: -0.025em;
}
`;
    return { slug: fresh.slug, format: "css", content };
  }

  if (options.format === "tailwind") {
    const colorVars = Object.entries(mergedVars)
      .filter(([k]) =>
        ["--taste-ground", "--taste-surface", "--taste-ink", "--taste-ink-soft", "--taste-line", "--taste-accent", "--taste-accent-ink"].includes(k),
      )
      .map(([k, v]) => `  --color-${k.replace("--taste-", "")}: ${v};`)
      .join("\n");

    const content = `/*
 * pintaste Tailwind v4 @theme — ${safeCssComment(fresh.digest.name)} (${safeCssComment(fresh.slug)})
 * Load fonts: ${safeCssComment(ds.googleFontsUrl)}
 * Feels: ${safeCssComment(feels)}
 * Avoid: ${safeCssComment(avoid)}
 */
@theme {
${colorVars}
  --font-display: ${mergedVars["--taste-display"] ?? ds.tokens["--taste-display"]};
  --font-sans: ${mergedVars["--taste-sans"] ?? ds.tokens["--taste-sans"]};
  --font-mono: ${mergedVars["--taste-mono"] ?? ds.tokens["--taste-mono"]};
  --radius-control: ${mergedVars["--taste-radius"] ?? ds.tokens["--taste-radius"]};
  --radius-panel: ${mergedVars["--taste-radius-panel"] ?? ds.tokens["--taste-radius-panel"]};
  --spacing-taste: ${mergedVars["--taste-space"] ?? ds.tokens["--taste-space"]};
  --ease-taste: ${mergedVars["--taste-ease"] ?? ds.tokens["--taste-ease"]};
}
`;
    return { slug: fresh.slug, format: "tailwind", content };
  }

  const displayFamily = extractLeadingFontName(mergedVars["--taste-display"], ds.fonts.display.family);
  const bodyFamily = extractLeadingFontName(mergedVars["--taste-sans"], ds.fonts.body.family);
  const monoFamily = extractLeadingFontName(mergedVars["--taste-mono"], ds.fonts.mono.family);

  // W3C Design Tokens JSON
  const tokenDoc = {
    $schema: "https://tr.designtokens.org/format/",
    meta: {
      name: fresh.digest.name,
      slug: fresh.slug,
      sourceUrl: fresh.digest.sourceUrl,
      archetype: ds.archetype,
      feels,
      rules,
      avoid,
      googleFontsUrl: ds.googleFontsUrl,
    },
    color: {
      ground: { $type: "color", $value: mergedVars["--taste-ground"] },
      surface: { $type: "color", $value: mergedVars["--taste-surface"] },
      ink: { $type: "color", $value: mergedVars["--taste-ink"] },
      inkSoft: { $type: "color", $value: mergedVars["--taste-ink-soft"] },
      line: { $type: "color", $value: mergedVars["--taste-line"] },
      accent: { $type: "color", $value: mergedVars["--taste-accent"] },
      accentInk: { $type: "color", $value: mergedVars["--taste-accent-ink"] },
    },
    typography: {
      displayFamily: { $type: "fontFamily", $value: displayFamily },
      bodyFamily: { $type: "fontFamily", $value: bodyFamily },
      monoFamily: { $type: "fontFamily", $value: monoFamily },
      scale: Object.fromEntries(
        ds.typeScale.map((step) => [
          step.role,
          {
            $type: "typography",
            $value: {
              fontFamily:
                step.family === "display"
                  ? displayFamily
                  : step.family === "mono"
                    ? monoFamily
                    : bodyFamily,
              fontWeight: step.weight,
              fontSize: `${step.sizePx}px`,
              lineHeight: `${step.lineHeightPx}px`,
              letterSpacing: step.tracking,
            },
          },
        ]),
      ),
    },
    dimension: {
      controlRadius: { $type: "dimension", $value: mergedVars["--taste-radius"] },
      panelRadius: { $type: "dimension", $value: mergedVars["--taste-radius-panel"] },
      spacingUnit: { $type: "dimension", $value: mergedVars["--taste-space"] },
    },
    motion: {
      duration: { $type: "duration", $value: mergedVars["--taste-duration"] },
      easing: { $type: "cubicBezier", $value: mergedVars["--taste-ease"] },
    },
  };

  return {
    slug: fresh.slug,
    format: "tokens",
    content: JSON.stringify(tokenDoc, null, 2),
  };
}
