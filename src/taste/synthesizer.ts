import type {
  AccentColor,
  DigestGradient,
  FontRoleSpec,
  FormProfile,
  PaletteSwatch,
  SynthesizedDesignSystem,
  TypeScaleStep,
  VisualDigest,
  VisualSignals,
} from "../types.js";
import {
  alpha,
  contrastRatio,
  ensureContrast,
  hexToOklch,
  mixHex,
  oklchToHex,
} from "./color.js";
import { selectTypography, typographyInputFromDigest, type TypographyPick } from "./fonts.js";
import { copyBankFor, svgDataUri } from "./primitives.js";
import { buildFormProfile } from "./profile.js";

export { contrastRatio } from "./color.js";

type SynthesisDigest = Pick<
  VisualDigest,
  "name" | "polarity" | "avgLuminance" | "avgChroma" | "warmth" | "aspectProfile" | "palette" | "pins" | "sampledCount"
> &
  Partial<Pick<VisualDigest, "slug" | "form" | "accents" | "gradients" | "harmony" | "hueDiversity">>;

/* ------------------------------------------------------------------ */
/* Colour                                                              */
/* ------------------------------------------------------------------ */

interface ColorSystem {
  ground: string;
  surface: string;
  ink: string;
  inkSoft: string;
  accent: string;
  accentText: string;
  accentInk: string;
  accents: string[];
  groundAlt?: string;
  inkAlt?: string;
}

const isNeutral = (s: PaletteSwatch) => s.oklch.c < 0.06;

function pickGround(palette: PaletteSwatch[], form: FormProfile): string {
  const dark = form.primaryMode === "dark";
  const inBand = palette
    .filter((s) => isNeutral(s) && (dark ? s.oklch.l < 0.38 : s.oklch.l > 0.62))
    .sort((a, b) => b.share - a.share);
  const candidate =
    inBand[0]?.hex ?? palette.find((s) => s.roleHint === "ground")?.hex ?? (dark ? "#111214" : "#f6f5f3");
  const o = hexToOklch(candidate);
  // Keep the measured hue and chroma; commit lightness to the mode so the ground never lands mid-grey.
  if (dark && o.l > 0.24) return oklchToHex({ l: 0.18, c: Math.min(o.c, 0.03), h: o.h });
  if (!dark && o.l < 0.9) return oklchToHex({ l: Math.max(0.93, o.l), c: Math.min(o.c * 0.8, 0.025), h: o.h });
  return candidate;
}

function pickAltGround(palette: PaletteSwatch[], form: FormProfile): string | undefined {
  if (!form.bimodal) return undefined;
  const altForm: FormProfile = { ...form, primaryMode: form.primaryMode === "dark" ? "light" : "dark" };
  return pickGround(palette, altForm);
}

function pickInk(palette: PaletteSwatch[], ground: string): string {
  const candidates = palette
    .filter((s) => s.oklch.c < 0.05)
    .map((s) => s.hex)
    .filter((hex) => contrastRatio(hex, ground) >= 7)
    .sort((a, b) => contrastRatio(b, ground) - contrastRatio(a, ground));
  if (candidates[0]) return candidates[0];
  const g = hexToOklch(ground);
  // A near-neutral ink tinted with the ground hue, pushed until it reads.
  const seed = oklchToHex({ l: g.l > 0.5 ? 0.2 : 0.95, c: Math.min(0.015, g.c), h: g.h });
  return ensureContrast(seed, ground, 7);
}

function collectAccents(digest: SynthesisDigest): string[] {
  const fromDigest = (digest.accents ?? []).map((a: AccentColor) => a.hex);
  if (fromDigest.length > 0) return fromDigest.slice(0, 5);
  return digest.palette
    .filter((s) => s.roleHint === "accent" || s.oklch.c >= 0.08)
    .sort((a, b) => b.oklch.c - a.oklch.c)
    .map((s) => s.hex)
    .slice(0, 5);
}

function buildColors(digest: SynthesisDigest, form: FormProfile): ColorSystem {
  const ground = pickGround(digest.palette, form);
  const g = hexToOklch(ground);
  const dark = form.primaryMode === "dark";

  const surfaceSwatch = digest.palette.find((s) => s.roleHint === "surface" && isNeutral(s));
  const surfaceDelta = surfaceSwatch ? surfaceSwatch.oklch.l - g.l : 0;
  const surface =
    surfaceSwatch && Math.abs(surfaceDelta) >= 0.02 && Math.abs(surfaceDelta) <= 0.14
      ? surfaceSwatch.hex
      : oklchToHex({ l: dark ? g.l + 0.06 : g.l - 0.035, c: g.c, h: g.h });

  const ink = pickInk(digest.palette, ground);
  const inkSoft = ensureContrast(mixHex(ink, ground, 0.38), ground, 4.5);

  const measuredAccents = collectAccents(digest);
  const accents = measuredAccents.length > 0 ? measuredAccents : [ink];
  const accent = accents[0];
  const accentText = ensureContrast(accent, ground, 4.5);
  const inkOptions = ["#ffffff", "#0b0b0c", ground, ink];
  const accentInk = inkOptions.sort((a, b) => contrastRatio(b, accent) - contrastRatio(a, accent))[0];

  const groundAlt = pickAltGround(digest.palette, form);
  const inkAlt = groundAlt ? pickInk(digest.palette, groundAlt) : undefined;

  return { ground, surface, ink, inkSoft, accent, accentText, accentInk, accents, groundAlt, inkAlt };
}

/* ------------------------------------------------------------------ */
/* Geometry, depth, material, motion                                   */
/* ------------------------------------------------------------------ */

const clampN = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(n)));

function deriveRadii(form: FormProfile): { control: number; panel: number; iconPct: number; label: string } {
  const r = form.cornerRadiusRatio;
  switch (form.cornerModel) {
    case "sharp":
      return { control: r > 0.01 ? 2 : 0, panel: 0, iconPct: 0, label: "square edges" };
    case "soft":
      return { control: clampN(40 * r, 4, 8), panel: clampN(320 * r * 0.5, 8, 16), iconPct: 12, label: "soft circular radii" };
    case "round":
      return { control: clampN(40 * r, 8, 14), panel: clampN(320 * r * 0.5, 14, 28), iconPct: 18, label: "generous circular radii" };
    case "squircle":
      return { control: 12, panel: clampN(320 * r * 0.6, 28, 56), iconPct: 22.37, label: "continuous superellipse corners" };
    case "pill":
      return { control: 999, panel: 24, iconPct: 50, label: "capsule controls" };
  }
}

const MOTION: Record<FormProfile["motion"], { ease: string; duration: number; press: string; pressMs: number; scale: number; summary: string }> = {
  spring: { ease: "cubic-bezier(.2,.8,.2,1)", duration: 240, press: "cubic-bezier(.34,1.56,.64,1)", pressMs: 380, scale: 0.96, summary: "springy press (scale .96, overshoot release); hover raises the glow" },
  daylight: { ease: "cubic-bezier(.25,.1,.25,1)", duration: 480, press: "cubic-bezier(.25,.1,.25,1)", pressMs: 220, scale: 1, summary: "slow daylight fades on opacity and background; no bounce or lift" },
  drift: { ease: "cubic-bezier(.16,1,.3,1)", duration: 320, press: "cubic-bezier(.16,1,.3,1)", pressMs: 240, scale: 0.99, summary: "drift and focus-pull (blur-to-sharp reveals, 2px lift); nothing springs" },
  crisp: { ease: "cubic-bezier(.2,.8,.2,1)", duration: 180, press: "cubic-bezier(.2,.8,.2,1)", pressMs: 120, scale: 0.98, summary: "crisp, short transitions with a 1px lift" },
};

function grainDataUri(grain: number): string {
  const freq = (0.65 + 0.3 * grain).toFixed(2);
  return svgDataUri(
    `<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'><filter id='g'><feTurbulence type='fractalNoise' baseFrequency='${freq}' numOctaves='2' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter><rect width='100%' height='100%' filter='url(#g)'/></svg>`,
  );
}

function gradientToken(form: FormProfile, colors: ColorSystem, gradients: DigestGradient[]): string | undefined {
  if (form.gradient < 0.2 && gradients.length === 0) return undefined;
  const a = colors.accents;
  if (form.medium === "print" || form.materialModel === "grain") {
    return `radial-gradient(40% 55% at 35% 45%, ${a[0]}, transparent 70%), radial-gradient(45% 60% at 70% 55%, ${a[1] ?? a[0]}, transparent 70%), ${colors.surface}`;
  }
  const g = gradients.find((x) => x.kind === "hue-sweep") ?? gradients[0];
  if (g && g.stops.length >= 2) {
    const stops = g.stops.join(", ");
    return form.medium === "render" ? `radial-gradient(closest-side, ${colors.ground} 30%, ${stops})` : `linear-gradient(135deg, ${stops})`;
  }
  return `linear-gradient(135deg, ${a[0]}, ${a[1] ?? colors.surface})`;
}

function buildTokens(form: FormProfile, colors: ColorSystem, gradients: DigestGradient[], fonts: TypographyPick, radii: ReturnType<typeof deriveRadii>, spacing: number): Record<string, string> {
  const dark = form.primaryMode === "dark";
  const motion = MOTION[form.motion];
  const g = hexToOklch(colors.ground);
  const shadowTint = dark ? "#000000" : oklchToHex({ l: 0.22, c: Math.min(0.04, g.c + 0.02), h: g.h });

  const shadows: Record<FormProfile["depthModel"], [string, string]> = {
    flat: ["none", `0 1px 0 ${alpha(shadowTint, 0.06)}`],
    contact: [`0 1px 0 ${alpha(shadowTint, dark ? 0.4 : 0.08)}, 0 18px 32px -24px ${alpha(shadowTint, dark ? 0.7 : 0.35)}`, `0 1px 0 ${alpha(shadowTint, dark ? 0.45 : 0.1)}, 0 24px 40px -22px ${alpha(shadowTint, dark ? 0.75 : 0.42)}`],
    soft: dark
      ? [`0 1px 2px ${alpha(shadowTint, 0.3)}, 0 18px 40px -20px ${alpha(shadowTint, 0.6)}`, `0 2px 4px ${alpha(shadowTint, 0.35)}, 0 28px 56px -22px ${alpha(shadowTint, 0.7)}`]
      : [`0 1px 2px ${alpha(shadowTint, 0.06)}, 0 18px 40px -22px ${alpha(shadowTint, 0.28)}`, `0 2px 4px ${alpha(shadowTint, 0.08)}, 0 28px 56px -24px ${alpha(shadowTint, 0.36)}`],
    layered: [`0 12px 28px -14px ${alpha(shadowTint, dark ? 0.6 : 0.3)}`, `inset 0 -10px 24px rgba(0,0,0,.35), 0 30px 60px -18px ${alpha(shadowTint, dark ? 0.75 : 0.4)}`],
  };
  const [shadow, shadowRaised] = shadows[form.depthModel];
  const sharpMatte = form.cornerModel === "sharp" && (form.materialModel === "matte" || form.materialModel === "mixed");

  const tokens: Record<string, string> = {
    "--taste-ground": colors.ground,
    "--taste-surface": colors.surface,
    "--taste-ink": colors.ink,
    "--taste-ink-soft": colors.inkSoft,
    "--taste-line": alpha(colors.ink, dark ? 0.14 : 0.11),
    "--taste-line-strong": alpha(colors.ink, dark ? 0.26 : 0.22),
    "--taste-accent": colors.accent,
    "--taste-accent-text": colors.accentText,
    "--taste-accent-ink": colors.accentInk,
  };
  colors.accents.slice(1, 5).forEach((hex, i) => {
    tokens[`--taste-accent-${i + 2}`] = hex;
  });
  if (colors.groundAlt && colors.inkAlt) {
    tokens["--taste-ground-alt"] = colors.groundAlt;
    tokens["--taste-ink-alt"] = colors.inkAlt;
  }

  const stack = (spec: TypographyPick["display"]) => {
    const generic =
      spec.classification === "monospace"
        ? 'ui-monospace, SFMono-Regular, Menlo, monospace'
        : /^serif-|^slab$/.test(spec.classification)
          ? 'Georgia, "Times New Roman", serif'
          : "ui-sans-serif, system-ui, -apple-system, sans-serif";
    return `"${spec.family}", ${generic}`;
  };
  Object.assign(tokens, {
    "--taste-display": stack(fonts.display),
    "--taste-sans": stack(fonts.body),
    "--taste-mono": stack(fonts.mono),
    "--taste-type-ratio": String(fonts.voice.scaleRatio),
    "--taste-tracking-display": fonts.voice.displayTracking,
    "--taste-label-case": fonts.voice.labelCase,
    "--taste-label-tracking": fonts.voice.labelTracking,
    "--taste-radius": radii.control >= 999 ? "999px" : `${radii.control}px`,
    "--taste-radius-panel": `${radii.panel}px`,
    "--taste-radius-icon": `${radii.iconPct}%`,
    "--taste-radius-icon-px": `${Math.round((112 * radii.iconPct) / 100)}px`,
    "--taste-space": `${spacing}px`,
    "--taste-stroke": sharpMatte ? "2px" : "1px",
    "--taste-stroke-color": sharpMatte ? colors.ink : form.materialModel === "glass" ? "rgba(255,255,255,.16)" : alpha(colors.ink, 0.14),
    "--taste-shadow": shadow,
    "--taste-shadow-raised": shadowRaised,
    "--taste-ease": motion.ease,
    "--taste-duration": `${motion.duration}ms`,
    "--taste-ease-press": motion.press,
    "--taste-duration-press": `${motion.pressMs}ms`,
    "--taste-press-scale": String(motion.scale),
  });

  if (form.gloss >= 0.2 || form.materialModel === "glossy") {
    tokens["--taste-highlight"] = `inset 0 1px 0 rgba(255,255,255,${(0.1 + 0.25 * form.gloss).toFixed(2)})`;
  }
  if (form.glow >= 0.2) {
    tokens["--taste-glow"] = `0 0 48px -8px color-mix(in oklch, var(--taste-accent) ${Math.round(30 + 50 * form.glow)}%, transparent)`;
  }
  if ((form.gloss >= 0.25 || form.materialModel === "glossy" || form.materialModel === "glass") && colors.accents.length >= 3) {
    const a = colors.accents;
    tokens["--taste-rim"] = `conic-gradient(from 210deg, ${a[0]}, ${a[1]}, #ffffff 20%, ${a[2]}, ${a[3] ?? a[0]}, transparent 75%, ${a[0]})`;
  }
  const gradient = gradientToken(form, colors, gradients);
  if (gradient) tokens["--taste-gradient"] = gradient;
  if (form.glass >= 0.25 || form.materialModel === "glass") {
    tokens["--taste-glass-bg"] = dark ? "rgba(255,255,255,.06)" : "rgba(255,255,255,.55)";
    tokens["--taste-glass-blur"] = "blur(18px) saturate(1.4)";
  }
  if (form.grain >= 0.3 || form.materialModel === "grain") {
    tokens["--taste-grain"] = grainDataUri(form.grain);
    tokens["--taste-grain-opacity"] = (0.15 + 0.35 * form.grain).toFixed(2);
    tokens["--taste-grain-blend"] = dark ? "soft-light" : "overlay";
  }
  return tokens;
}

/* ------------------------------------------------------------------ */
/* Language: archetype, feels, rules, avoid                            */
/* ------------------------------------------------------------------ */

const MATERIAL_WORD: Record<FormProfile["materialModel"], string> = { glossy: "Luminous", glass: "Glass", grain: "Grain", matte: "Matte", mixed: "Mixed-Finish" };
const CORNER_WORD: Record<FormProfile["cornerModel"], string> = { squircle: "Squircle", sharp: "Orthogonal", soft: "Soft-Cornered", round: "Rounded", pill: "Capsule" };
const MEDIUM_WORD: Record<FormProfile["medium"], string> = { render: "3D Render", photo: "Photographic", print: "Print", illustration: "Illustrated", ui: "Interface", mixed: "Collage" };
const MATERIAL_PHRASE: Record<FormProfile["materialModel"], string> = {
  glossy: "objects lit from inside with specular edges",
  glass: "translucent layers floating over colour",
  grain: "light diffused through grain and paper",
  matte: "matte surfaces under natural light",
  mixed: "a mix of matte and polished finishes",
};
const CORNER_PHRASE: Record<FormProfile["cornerModel"], string> = {
  squircle: "continuous squircle corners",
  sharp: "hard orthogonal edges",
  soft: "softly eased corners",
  round: "generous rounded forms",
  pill: "capsule forms",
};
const DEPTH_PHRASE: Record<FormProfile["depthModel"], string> = {
  layered: "deep layered elevation",
  soft: "soft ambient lift",
  contact: "contact shadows only",
  flat: "flat planes",
};

function colourPhrase(accentCount: number, hueDiversity: number, harmony: string | undefined): string {
  if (harmony === "iridescent" || harmony === "rainbow") return "a spectrum of hues held at the edges";
  if (accentCount === 0 || harmony === "neutral") return "a restrained neutral palette";
  if (accentCount === 1 || harmony === "neutral-with-pop") return "one decisive accent";
  if (hueDiversity >= 0.45) return `${accentCount} recurring hues`;
  return `${harmony ?? "related"} accents`;
}

function buildArchetype(form: FormProfile): string {
  const mode = form.bimodal
    ? form.primaryMode === "dark"
      ? "Bimodal · Dark Primary"
      : "Bimodal · Light Primary"
    : form.primaryMode === "dark"
      ? "Low-Key"
      : "Daylight";
  return `${MATERIAL_WORD[form.materialModel]} ${CORNER_WORD[form.cornerModel]} ${MEDIUM_WORD[form.medium]} · ${mode}`;
}

function accentChroma(digest: SynthesisDigest): number {
  const accents = digest.accents ?? [];
  if (accents.length === 0) return 0;
  return accents.reduce((sum, a) => sum + a.oklch.c * Math.min(1, a.pinCoverage * 2), 0) / accents.length;
}

/* ------------------------------------------------------------------ */
/* Entry point                                                         */
/* ------------------------------------------------------------------ */

export function synthesizeDesignSystem(digest: SynthesisDigest, signals: VisualSignals): SynthesizedDesignSystem {
  const form =
    digest.form ??
    buildFormProfile({
      signals,
      polarity: digest.polarity,
      avgLuminance: digest.avgLuminance,
      name: digest.name,
      pinTitles: digest.pins.map((p) => p.title),
      palette: digest.hueDiversity !== undefined ? { hueDiversity: digest.hueDiversity, gradients: [], accents: [] } : null,
    });

  const colors = buildColors(digest, form);
  const fonts = selectTypography({
    ...typographyInputFromDigest(
      { slug: digest.slug ?? digest.name, name: digest.name, polarity: digest.polarity, warmth: digest.warmth, avgLuminance: digest.avgLuminance, avgChroma: digest.avgChroma, pins: digest.pins },
      signals,
      digest.form
        ? { cornerRadiusRatio: form.cornerRadiusRatio, gloss: form.gloss, gradient: form.gradient, depth: form.depth, hueDiversity: form.hueDiversity }
        : digest.hueDiversity !== undefined
          ? { hueDiversity: form.hueDiversity }
          : undefined,
    ),
    polarity: form.primaryMode === "dark" ? "dark" : digest.polarity === "dark" ? "mixed" : digest.polarity,
    // Board-average chroma is diluted by neutral grounds; recurring accents are the better colour signal.
    avgChroma: Math.max(digest.avgChroma, accentChroma(digest) * 0.6),
    mediumWeights: form.mediumWeights,
  });
  const radii = deriveRadii(form);
  const spacing = signals.densityClass === "minimal" ? 28 : signals.densityClass === "dense" ? 16 : 22;
  const motion = MOTION[form.motion];
  const tokens = buildTokens(form, colors, digest.gradients ?? [], fonts, radii, spacing);
  const copy = copyBankFor(form, digest.sampledCount, digest.name);
  const voice = fonts.voice;

  const displaySpec: FontRoleSpec = { family: fonts.display.family, weights: fonts.display.weights, role: fonts.display.role };
  const bodySpec: FontRoleSpec = { family: fonts.body.family, weights: fonts.body.weights, role: fonts.body.role };
  const monoSpec: FontRoleSpec = { family: fonts.mono.family, weights: fonts.mono.weights, role: fonts.mono.role };

  const step = (role: string) => voice.steps.find((s) => s.role === role);
  const h1 = step("h1") ?? { sizePx: Math.round(voice.bodySizePx * voice.scaleRatio ** 3), lineHeightPx: 0 };
  const h3 = step("h3") ?? { sizePx: Math.round(voice.bodySizePx * voice.scaleRatio), lineHeightPx: 0 };
  const caption = step("caption") ?? { sizePx: Math.max(11, voice.bodySizePx - 2), lineHeightPx: 0 };
  const label = step("label") ?? { sizePx: 11, lineHeightPx: 15 };
  const lh = (size: number, ratio: number) => Math.round(size * ratio);

  const typeScale: TypeScaleStep[] = [
    { role: "display", family: "display", weight: voice.displayWeight, sizePx: voice.displaySizePx, lineHeightPx: lh(voice.displaySizePx, voice.displayLineHeight), tracking: voice.displayTracking, sample: copy.displaySample },
    { role: "headline", family: "display", weight: voice.headlineWeight, sizePx: h1.sizePx, lineHeightPx: h1.lineHeightPx || lh(h1.sizePx, 1.15), tracking: voice.displayTracking, sample: copy.headlineSample },
    { role: "section", family: "body", weight: 600, sizePx: h3.sizePx, lineHeightPx: h3.lineHeightPx || lh(h3.sizePx, 1.3), tracking: "-0.01em", sample: copy.sectionSample },
    { role: "body", family: "body", weight: 400, sizePx: voice.bodySizePx, lineHeightPx: lh(voice.bodySizePx, voice.bodyLineHeight), tracking: voice.bodyTracking, sample: copy.bodySample },
    { role: "caption", family: "body", weight: 500, sizePx: caption.sizePx, lineHeightPx: caption.lineHeightPx || lh(caption.sizePx, 1.35), tracking: "0em", sample: copy.captionSample },
    { role: "label", family: "mono", weight: fonts.mono.weights[0] ?? 400, sizePx: label.sizePx, lineHeightPx: label.lineHeightPx || lh(label.sizePx, 1.35), tracking: voice.labelTracking, sample: `${copy.kicker} · ${colors.accent.toUpperCase()}` },
  ];

  const archetype = buildArchetype(form);
  const accentCount = (digest.accents ?? []).length || colors.accents.filter((a) => a !== colors.ink).length;
  const feels = `${MEDIUM_WORD[form.medium]}: ${MATERIAL_PHRASE[form.materialModel]}, ${CORNER_PHRASE[form.cornerModel]}, ${DEPTH_PHRASE[form.depthModel]} and ${colourPhrase(accentCount, form.hueDiversity, digest.harmony)}; ${form.bimodal ? `${form.primaryMode} ground with a ${form.primaryMode === "dark" ? "light" : "dark"} alternate` : `${form.primaryMode} ground`}.`;

  const ratio = contrastRatio(colors.ink, colors.ground).toFixed(1);
  const accentList = colors.accents.filter((a) => a !== colors.ink);
  const accentClause =
    accentList.length > 1
      ? `accents ${accentList.slice(0, 3).join(" ")} at measured chroma, one hue per element`
      : accentList.length === 1
        ? `one accent ${colors.accent} under 10% of any view`
        : "no accent hue: emphasis from ink, weight, scale";
  const rules: string[] = [
    `Ground ${colors.ground}${colors.groundAlt ? ` (alt ${colors.groundAlt})` : ""}, ink ${colors.ink} ${ratio}:1; ${accentClause}`,
    `Display ${fonts.display.family} ${voice.displayWeight} ${voice.displaySizePx}px, ratio ${voice.scaleRatio}; body ${fonts.body.family} ${voice.bodySizePx}px; labels ${fonts.mono.family}${voice.labelCase === "uppercase" ? " caps" : ""}${voice.italicAccents ? "; one italic word" : ""}`,
    `Corners: ${radii.label}; ${tokens["--taste-radius"]} controls, ${tokens["--taste-radius-panel"]} panels${form.cornerModel === "squircle" ? `, icons ${radii.iconPct}% superellipse` : ""}`,
    form.depthModel === "layered"
      ? `Raised surfaces: 1px top highlight, 30px/60px cast shadow and a glow in their own hue`
      : form.depthModel === "flat"
        ? `Depth from colour and ${form.grain >= 0.3 ? "grain" : "tone"}, 0 drop shadows: planes stay flat`
        : form.cornerModel === "sharp"
          ? `Frame with ${tokens["--taste-stroke"]} solid ink rules; contact shadows only under freestanding objects`
          : `Lift surfaces with an 18px/40px ground-tinted ambient shadow, never heavy outlines`,
    form.materialModel === "grain"
      ? `Gradient fields carry fractal grain at ${tokens["--taste-grain-opacity"] ?? "0.3"} opacity; light has no hard edges`
      : form.materialModel === "glass"
        ? `Glass panels: 18px backdrop blur over colour, edged by a 1px light rim`
        : form.materialModel === "glossy"
          ? `Colour lives in a 2px chromatic rim and auras; centres stay dark or white so glyphs read`
          : `Keep ~${Math.max(25, Math.round(signals.negativeSpaceRatio * 100))}% of each view as calm ground; one focal object per view`,
    `Motion: ${motion.summary}, ${tokens["--taste-duration"]}`,
  ].map((rule) => (rule.length > 130 ? `${rule.slice(0, 127).trimEnd()}…` : rule));

  const avoid: string[] = [
    form.cornerModel === "squircle"
      ? "circular-arc border-radius on tiles (use the superellipse)"
      : form.cornerModel === "sharp"
        ? "rounded cards, pills and soft SaaS drop shadows"
        : form.cornerModel === "pill"
          ? "hard-cornered rectangular controls"
          : "0px brutalist corners and heavy black outlines",
    form.materialModel === "glossy" || form.materialModel === "glass"
      ? "flat fills and hairline cards with no light in them"
      : form.materialModel === "grain"
        ? "clean grainless digital gradients, glossy highlights and glass"
        : "glossy highlights, glass effects and neon glow",
    form.bimodal
      ? "mid-grey grounds: commit to the ground or its alternate"
      : accentList.length >= 3
        ? "more than two accent hues inside one component"
        : accentList.length === 1
          ? "a second accent hue competing with the first"
          : "introducing saturated colour the board does not have",
  ];

  return {
    archetype,
    feels,
    rules,
    avoid,
    swaps: fonts.swaps,
    tokens,
    googleFontsUrl: fonts.googleFontsUrl,
    fonts: { display: displaySpec, body: bodySpec, mono: monoSpec },
    typeScale,
    form,
    typography: {
      rationale: fonts.rationale,
      drivers: fonts.drivers,
      alternates: {
        display: fonts.alternates.display.map((a) => a.family),
        body: fonts.alternates.body.map((a) => a.family),
        mono: fonts.alternates.mono.map((a) => a.family),
      },
    },
    geometry: {
      controlRadiusPx: radii.control >= 999 ? 999 : radii.control,
      panelRadiusPx: radii.panel,
      borderWidthPx: form.cornerModel === "sharp" && form.materialModel !== "glossy" ? 2 : 1,
      spacingUnitPx: spacing,
      motionDurationMs: motion.duration,
      easing: motion.ease,
    },
  };
}
