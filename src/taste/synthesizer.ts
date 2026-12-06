import type {
  FontRoleSpec,
  PaletteSwatch,
  SynthesizedDesignSystem,
  TypeScaleStep,
  VisualDigest,
  VisualSignals,
} from "../types.js";

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [128, 128, 128];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHexStr(r: number, g: number, b: number): string {
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return "#" + [c(r), c(g), c(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(hexA: string, hexB: string): number {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

function mixHex(hexA: string, hexB: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  return rgbToHexStr(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

function pickGroundAndInk(
  palette: PaletteSwatch[],
  polarity: VisualDigest["polarity"],
): { ground: string; surface: string; ink: string; inkSoft: string; accent: string; accentInk: string } {
  const isDark = polarity === "dark";
  const defaultGround = isDark ? "#111214" : "#f7f6f4";
  const defaultInk = isDark ? "#ededeb" : "#141514";

  const groundCandidate = palette.find((s) => s.roleHint === "ground")?.hex ?? defaultGround;
  const groundLum = relativeLuminance(groundCandidate);

  // If primary ground is mid-tone where neither white nor dark hits cleanly, softly shift toward polarity anchor
  let ground = groundCandidate;
  if (isDark && groundLum > 0.18) {
    ground = mixHex(groundCandidate, "#101113", 0.78);
  } else if (!isDark && groundLum < 0.55) {
    ground = mixHex(groundCandidate, "#faf9f7", 0.72);
  }

  // Guarantee at least one extreme anchor achieves >= 4.5:1 WCAG AA contrast against ground
  const bestAnchorFor = (g: string): string =>
    contrastRatio("#0f1010", g) >= contrastRatio("#f5f5f3", g) ? "#0f1010" : "#f5f5f3";
  if (contrastRatio(bestAnchorFor(ground), ground) < 4.5) {
    const nudgeTarget = isDark ? "#101113" : "#faf9f7";
    let step = 0.15;
    while (step <= 1) {
      const candidate = mixHex(ground, nudgeTarget, step);
      if (contrastRatio(bestAnchorFor(candidate), candidate) >= 4.8) {
        ground = candidate;
        break;
      }
      step += 0.15;
    }
    if (contrastRatio(bestAnchorFor(ground), ground) < 4.5) {
      ground = nudgeTarget;
    }
  }

  const surfaceCandidate = palette.find((s) => s.roleHint === "surface")?.hex;
  const surface =
    surfaceCandidate && contrastRatio(surfaceCandidate, ground) <= 2.2
      ? mixHex(ground, surfaceCandidate, 0.55)
      : isDark
        ? mixHex(ground, "#ffffff", 0.06)
        : mixHex(ground, "#ffffff", 0.65);

  const inkCandidates = [...palette]
    .filter((s) => s.hex !== groundCandidate)
    .sort((a, b) => contrastRatio(b.hex, ground) - contrastRatio(a.hex, ground));

  let ink = inkCandidates[0]?.hex ?? defaultInk;
  if (contrastRatio(ink, ground) < 4.5) {
    // Darken or lighten the best candidate until >= 4.5:1 WCAG AA
    const anchor = bestAnchorFor(ground);
    let step = 0.25;
    while (step <= 1) {
      const candidate = mixHex(ink, anchor, step);
      if (contrastRatio(candidate, ground) >= 4.8) {
        ink = candidate;
        break;
      }
      step += 0.15;
    }
    if (contrastRatio(ink, ground) < 4.5) ink = anchor;
  }

  const inkSoft = mixHex(ink, ground, 0.38);

  const accentSwatch =
    palette.find((s) => s.roleHint === "accent") ??
    [...palette].sort((a, b) => b.oklch.c - a.oklch.c)[0];
  let accent = accentSwatch?.hex ?? (isDark ? "#60a5fa" : "#2563eb");
  if (contrastRatio(accent, ground) < 2.2) {
    accent = isDark ? mixHex(accent, "#ffffff", 0.35) : mixHex(accent, "#000000", 0.35);
  }

  const accentInk =
    contrastRatio("#ffffff", accent) >= contrastRatio("#111111", accent) ? "#ffffff" : "#111111";

  return { ground, surface, ink, inkSoft, accent, accentInk };
}

function selectFontPairing(
  digest: Pick<VisualDigest, "name" | "polarity" | "warmth" | "pins">,
  signals: VisualSignals,
): {
  display: FontRoleSpec;
  body: FontRoleSpec;
  mono: FontRoleSpec;
  googleFontsUrl: string;
  swaps: string;
} {
  const textCorpus = `${digest.name} ${digest.pins.map((p) => p.title).join(" ")}`.toLowerCase();
  const isEditorial = /\b(?:editorial|magazine|book|serif|print|poster|type|typography|fashion)\b/.test(textCorpus);
  const isTech = /\b(?:dev|developer|terminal|code|coding|dash|dashboard|saas|app|system|interface|ui|web)\b/.test(textCorpus);

  if (isEditorial || (digest.warmth === "warm" && signals.geometryClass !== "architectural")) {
    return {
      display: { family: "Instrument Serif", weights: [400], role: "display headlines & pull quotes" },
      body: { family: "Plus Jakarta Sans", weights: [400, 500, 600], role: "UI body, cards & controls" },
      mono: { family: "JetBrains Mono", weights: [400, 500], role: "tokens, indices & specs" },
      googleFontsUrl:
        "https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=JetBrains+Mono:wght@400;500&family=Plus+Jakarta+Sans:wght@400;500;600&display=swap",
      swaps: "Editorial serif pairing: Instrument Serif + Plus Jakarta Sans (open-licence Google Fonts)",
    };
  }

  if (signals.geometryClass === "architectural" || signals.densityClass === "minimal") {
    return {
      display: { family: "Space Grotesk", weights: [500, 600], role: "spatial headings & numerals" },
      body: { family: "Inter", weights: [400, 500, 600], role: "body copy & interface chrome" },
      mono: { family: "IBM Plex Mono", weights: [400, 500], role: "dimensions, hex codes & labels" },
      googleFontsUrl:
        "https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Inter:wght@400;500;600&family=Space+Grotesk:wght@500;600&display=swap",
      swaps: "Architectural grotesk pairing: Space Grotesk + Inter + IBM Plex Mono (open-licence)",
    };
  }

  if (isTech || digest.polarity === "dark") {
    return {
      display: { family: "Inter Tight", weights: [500, 600], role: "tight technical display headings" },
      body: { family: "Inter", weights: [400, 500], role: "dense UI copy & navigation" },
      mono: { family: "JetBrains Mono", weights: [400, 500], role: "metrics, shortcuts & tokens" },
      googleFontsUrl:
        "https://fonts.googleapis.com/css2?family=Inter+Tight:wght@500;600&family=Inter:wght@400;500&family=JetBrains+Mono:wght@400;500&display=swap",
      swaps: "Technical sans pairing: Inter Tight + Inter + JetBrains Mono (open-licence)",
    };
  }

  return {
    display: { family: "Syne", weights: [600, 700], role: "expressive titles & focal headers" },
    body: { family: "DM Sans", weights: [400, 500, 600], role: "readable UI & editorial body" },
    mono: { family: "Space Mono", weights: [400, 700], role: "tags & technical annotations" },
    googleFontsUrl:
      "https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600&family=Space+Mono:wght@400;700&family=Syne:wght@600;700&display=swap",
    swaps: "Expressive studio pairing: Syne + DM Sans + Space Mono (open-licence)",
  };
}

function deriveGeometry(signals: VisualSignals): SynthesizedDesignSystem["geometry"] {
  if (signals.geometryClass === "architectural") {
    return {
      controlRadiusPx: 2,
      panelRadiusPx: 4,
      borderWidthPx: 1,
      spacingUnitPx: signals.densityClass === "minimal" ? 28 : 20,
      motionDurationMs: 180,
      easing: "cubic-bezier(.16,1,.3,1)",
    };
  }
  if (signals.geometryClass === "organic") {
    return {
      controlRadiusPx: 12,
      panelRadiusPx: 18,
      borderWidthPx: 1,
      spacingUnitPx: 24,
      motionDurationMs: 280,
      easing: "cubic-bezier(.22,1,.36,1)",
    };
  }
  return {
    controlRadiusPx: 6,
    panelRadiusPx: 10,
    borderWidthPx: 1,
    spacingUnitPx: 22,
    motionDurationMs: 220,
    easing: "cubic-bezier(.2,.8,.2,1)",
  };
}

function buildArchetypeLabel(
  digest: Pick<VisualDigest, "polarity" | "warmth">,
  signals: VisualSignals,
): string {
  const tone =
    digest.polarity === "dark"
      ? "Low-Key Dark"
      : digest.polarity === "light"
        ? "Daylight"
        : "High-Contrast";
  const form =
    signals.geometryClass === "architectural"
      ? "Architectural Grid"
      : signals.geometryClass === "organic"
        ? "Atmospheric Tactile"
        : "Editorial Modern";
  const space =
    signals.densityClass === "minimal"
      ? "· Generous Negative Space"
      : signals.densityClass === "dense"
        ? "· High Information Density"
        : "";
  return `${tone} ${form} ${space}`.trim();
}

export function synthesizeDesignSystem(
  digest: Pick<
    VisualDigest,
    "name" | "polarity" | "avgLuminance" | "avgChroma" | "warmth" | "aspectProfile" | "palette" | "pins" | "sampledCount"
  >,
  signals: VisualSignals,
): SynthesizedDesignSystem {
  const colors = pickGroundAndInk(digest.palette, digest.polarity);
  const fonts = selectFontPairing(digest, signals);
  const geometry = deriveGeometry(signals);
  const archetype = buildArchetypeLabel(digest, signals);

  const isDark = digest.polarity === "dark";
  const lineColor = isDark ? "rgba(255,255,255,.11)" : "rgba(0,0,0,.11)";
  const lineStrong = isDark ? "rgba(255,255,255,.22)" : "rgba(0,0,0,.22)";

  const displayStack = `"${fonts.display.family}", ui-sans-serif, system-ui, sans-serif`;
  const bodyStack = `"${fonts.body.family}", ui-sans-serif, system-ui, -apple-system, sans-serif`;
  const monoStack = `"${fonts.mono.family}", ui-monospace, SFMono-Regular, Menlo, monospace`;

  const tokens: Record<string, string> = {
    "--taste-ground": colors.ground,
    "--taste-surface": colors.surface,
    "--taste-ink": colors.ink,
    "--taste-ink-soft": colors.inkSoft,
    "--taste-line": lineColor,
    "--taste-line-strong": lineStrong,
    "--taste-accent": colors.accent,
    "--taste-accent-ink": colors.accentInk,
    "--taste-display": displayStack,
    "--taste-sans": bodyStack,
    "--taste-mono": monoStack,
    "--taste-radius": `${geometry.controlRadiusPx}px`,
    "--taste-radius-panel": `${geometry.panelRadiusPx}px`,
    "--taste-space": `${geometry.spacingUnitPx}px`,
    "--taste-ease": geometry.easing,
    "--taste-duration": `${geometry.motionDurationMs}ms`,
  };

  const displaySize = signals.densityClass === "minimal" ? 44 : 38;
  const displayWeight = fonts.display.weights[0] ?? 500;
  const typeScale: TypeScaleStep[] = [
    {
      role: "display",
      family: "display",
      weight: displayWeight,
      sizePx: displaySize,
      lineHeightPx: Math.round(displaySize * 1.05),
      tracking: "-0.03em",
      sample: "Form follows measured proportion",
    },
    {
      role: "headline",
      family: "display",
      weight: fonts.display.weights[fonts.display.weights.length - 1] ?? 500,
      sizePx: 26,
      lineHeightPx: 30,
      tracking: "-0.02em",
      sample: `${digest.name} spatial study`,
    },
    {
      role: "section",
      family: "body",
      weight: 600,
      sizePx: 18,
      lineHeightPx: 24,
      tracking: "-0.015em",
      sample: "Structured surfaces & quiet hierarchy",
    },
    {
      role: "body",
      family: "body",
      weight: 400,
      sizePx: 14,
      lineHeightPx: 22,
      tracking: "-0.005em",
      sample: "Balanced contrast and tactile surfaces derived directly from the moodboard.",
    },
    {
      role: "caption",
      family: "body",
      weight: 500,
      sizePx: 12,
      lineHeightPx: 16,
      tracking: "0em",
      sample: `${digest.sampledCount} references · ${digest.polarity} polarity · ${digest.warmth}`,
    },
    {
      role: "mono",
      family: "mono",
      weight: 500,
      sizePx: 11,
      lineHeightPx: 15,
      tracking: "0.04em",
      sample: `${colors.ground.toUpperCase()} / ${colors.ink.toUpperCase()} · R${geometry.controlRadiusPx}`,
    },
  ];

  const primaryPct = digest.palette[0]?.share ?? 45;
  const accentPct = digest.palette.find((s) => s.roleHint === "accent")?.share ?? 5;
  const calmPct = Math.round(signals.negativeSpaceRatio * 100);
  const gridPct = Math.round(signals.gridLinearity * 100);
  const ratioValue = contrastRatio(colors.ink, colors.ground).toFixed(1);

  const feels = `${archetype.toLowerCase()}; ${digest.warmth} tone (lum ${digest.avgLuminance}), ${calmPct}% calm negative space, ${gridPct}% orthogonal edge alignment`;

  const rules = [
    `Ground ${colors.ground} (${primaryPct}% field) with ${colors.ink} ink (${ratioValue}:1 contrast) and ${colors.accent} accent (${accentPct}% max)`,
    `Display in ${fonts.display.family} ${displayWeight} at ${displaySize}/${Math.round(displaySize * 1.05)} (-0.03em); UI body ${fonts.body.family} 14/22`,
    `Geometry: ${geometry.controlRadiusPx}px controls, ${geometry.panelRadiusPx}px panels, 1px hairline borders, ${geometry.spacingUnitPx}px base rhythm`,
    `Composition: keep ~${Math.max(25, calmPct)}% breathing room; ${signals.geometryClass === "architectural" ? "align containers on crisp 90deg structural rules" : "use layered surface elevation over heavy outlines"}`,
    `Motion: ${geometry.motionDurationMs}ms ${geometry.easing}, subtle <= 4px shift or color-only hover`,
  ];

  const avoid = [
    isDark ? "pure #ffffff glare or neon multi-color gradients" : "heavy dark drop shadows or muddy low-contrast grey text",
    accentPct <= 8 ? `overusing ${colors.accent} accent above 10% viewport area` : "unbounded saturated fills",
    signals.geometryClass === "architectural" ? "pill-shaped 999px containers or soft bubbly shadows" : "harsh 0px brutalist black borders",
  ];

  return {
    archetype,
    feels,
    rules,
    avoid,
    swaps: fonts.swaps,
    tokens,
    googleFontsUrl: fonts.googleFontsUrl,
    fonts: {
      display: fonts.display,
      body: fonts.body,
      mono: fonts.mono,
    },
    typeScale,
    geometry,
  };
}
