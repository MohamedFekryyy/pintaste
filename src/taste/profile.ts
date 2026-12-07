import type {
  CornerModel,
  DepthModel,
  FormProfile,
  MaterialModel,
  MotionPersonality,
  TasteMedium,
  VisualSignals,
} from "../types.js";
import type { MaterialSignals } from "./materials.js";
import type { PaletteExtraction } from "./palette.js";

export interface FormProfileInput {
  signals: VisualSignals;
  materials?: MaterialSignals | null;
  palette?: Pick<PaletteExtraction, "hueDiversity" | "gradients" | "accents"> | null;
  /** Mean OKLCH lightness of each sampled pin. */
  pinLuminance?: number[];
  polarity: "light" | "dark" | "mixed";
  avgLuminance: number;
  /** Collection name and pin titles: weak lexical priors only, never echoed. */
  name?: string;
  pinTitles?: string[];
}

const MEDIA: TasteMedium[] = ["render", "photo", "illustration", "ui", "print", "mixed"];
const clamp01 = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0);
const r3 = (n: number) => Number(clamp01(n).toFixed(3));

const LEXICON: Array<{ re: RegExp; medium: TasteMedium }> = [
  { re: /\b(?:icons?|3d|render(?:s|ing)?|glass(?:morphism)?|widgets?|blender|c4d|octane|clay)\b/i, medium: "render" },
  { re: /\b(?:interiors?|house|home|apartment|architecture|architectural|concrete|room|villa|photography|photo|landscape|travel|fashion|lookbook)\b/i, medium: "photo" },
  { re: /\b(?:magazine|editorial|e?books?|posters?|print|typography|type|layout|spread|zine|risograph|grain|gradient)\b/i, medium: "print" },
  { re: /\b(?:illustration|illustrations|character|vector|flat|cartoon|doodle|sticker)\b/i, medium: "illustration" },
  { re: /\b(?:ui|ux|dashboard|app|apps|saas|interface|web|website|landing|mobile|dribbble)\b/i, medium: "ui" },
];

function lexicalPrior(name: string | undefined, titles: string[] | undefined): Record<TasteMedium, number> {
  const prior: Record<TasteMedium, number> = { render: 0, photo: 0, illustration: 0, ui: 0, print: 0, mixed: 0 };
  const corpus = [name ?? "", ...(titles ?? []).slice(0, 60)].filter(Boolean);
  if (corpus.length === 0) return prior;
  for (const text of corpus) {
    for (const { re, medium } of LEXICON) if (re.test(text)) prior[medium] += 1;
  }
  const total = Object.values(prior).reduce((a, b) => a + b, 0);
  if (total === 0) return prior;
  for (const m of MEDIA) prior[m] /= total;
  return prior;
}

function mediumFromMaterials(materials: MaterialSignals | null | undefined): Record<TasteMedium, number> {
  const out: Record<TasteMedium, number> = { render: 0, photo: 0, illustration: 0, ui: 0, print: 0, mixed: 0 };
  if (!materials) return out;
  const votes = materials.mediumVotes ?? {};
  const map: Record<string, TasteMedium> = {
    "3d-render": "render",
    photo: "photo",
    illustration: "illustration",
    ui: "ui",
    typography: "print",
    mixed: "mixed",
  };
  for (const [key, value] of Object.entries(votes)) {
    const target = map[key];
    if (target && typeof value === "number") out[target] += value;
  }
  // Grain plus soft gradients without gloss reads as print/painting rather than photo.
  out.print += clamp01(materials.grainNoise) * 0.35 * clamp01(1 - materials.glossiness);
  const total = Object.values(out).reduce((a, b) => a + b, 0);
  if (total === 0) {
    out[map[materials.mediumClass] ?? "mixed"] = 1;
    return out;
  }
  for (const m of MEDIA) out[m] /= total;
  return out;
}

function pickCornerModel(signals: VisualSignals, materials: MaterialSignals | null | undefined): { model: CornerModel; ratio: number } {
  const ratio = materials?.cornerRadiusRatio ?? null;
  switch (materials?.shapeClass) {
    case "squircle":
      return { model: "squircle", ratio: ratio ?? 0.22 };
    case "pill/circle":
      return { model: "pill", ratio: ratio ?? 0.5 };
    case "sharp":
      return { model: "sharp", ratio: ratio ?? 0 };
    case "rounded":
      return { model: (ratio ?? 0.1) < 0.09 ? "soft" : "round", ratio: ratio ?? 0.1 };
    case "organic":
      // Organic blobs are subjects, not containers: they suggest softness, not large radii.
      return { model: "soft", ratio: Math.min(ratio ?? 0.08, 0.1) };
    default:
      break;
  }
  if (signals.geometryClass === "architectural") return { model: "sharp", ratio: 0.01 };
  if (signals.geometryClass === "organic") return { model: "round", ratio: 0.14 };
  return { model: "soft", ratio: 0.05 };
}

function pickMaterialModel(materials: MaterialSignals | null | undefined, signals: VisualSignals): MaterialModel {
  if (!materials) return signals.textureEnergy > 0.35 ? "grain" : "matte";
  // finishClass is decided from board-averaged evidence; votes only flag a split board.
  const votes = Object.values(materials.finishVotes ?? {}).filter((v): v is number => typeof v === "number");
  const total = votes.reduce((a, b) => a + b, 0);
  const top = total > 0 ? Math.max(...votes) / total : 1;
  // When the averaged verdict contradicts a clear per-pin majority (e.g. soft glows read as
  // specular on a mostly matte board), the board is mixed rather than glossy. Boards of isolated,
  // clearly specular objects (product and icon renders) keep their glossy verdict.
  const v = materials.finishVotes ?? {};
  const matteVotes = (v.matte ?? 0) + (v.paper ?? 0) + (v.grainy ?? 0);
  const shinyVotes = (v.glossy ?? 0) + (v.metallic ?? 0) + (v.glass ?? 0);
  if ((materials.finishClass === "glossy" || materials.finishClass === "metallic" || materials.finishClass === "glass") && matteVotes > shinyVotes * 1.3 && !(materials.glossiness >= 0.35 && materials.isolatedSubjectShare >= 0.6)) {
    return "mixed";
  }
  switch (materials.finishClass) {
    case "glossy":
    case "metallic":
      return "glossy";
    case "glass":
      return "glass";
    case "grainy":
      return "grain";
    case "paper":
      return materials.grainNoise > 0.3 ? "grain" : "matte";
    default:
      return top < 0.5 ? "mixed" : "matte";
  }
}

function pickDepthModel(depth: number, glow: number): DepthModel {
  const d = Math.max(depth, glow * 0.8);
  if (d < 0.15) return "flat";
  if (d < 0.32) return "contact";
  if (d < 0.55) return "soft";
  return "layered";
}

function pickMotion(material: MaterialModel, medium: TasteMedium, corner: CornerModel): MotionPersonality {
  if (material === "glossy" || material === "glass" || medium === "render") return "spring";
  if (material === "grain" || medium === "print") return "drift";
  if (medium === "photo" && corner === "sharp") return "daylight";
  return "crisp";
}

/**
 * Turns measured signals into one categorical + continuous reading of the board.
 * Every categorical choice records the evidence that drove it.
 */
export function buildFormProfile(input: FormProfileInput): FormProfile {
  const { signals, materials, palette } = input;
  const evidence: string[] = [];

  const measuredMedium = mediumFromMaterials(materials);
  const prior = lexicalPrior(input.name, input.pinTitles);
  const hasMeasured = Object.values(measuredMedium).some((v) => v > 0);
  const hasPrior = Object.values(prior).some((v) => v > 0);
  const mediumWeights = {} as Record<TasteMedium, number>;
  for (const m of MEDIA) {
    const measured = hasMeasured ? measuredMedium[m] : 0;
    const lexical = hasPrior ? prior[m] : 0;
    mediumWeights[m] = r3(hasMeasured ? measured * 0.78 + lexical * 0.22 : lexical);
  }
  let medium: TasteMedium = "mixed";
  let best = 0;
  for (const m of MEDIA) {
    if (m === "mixed") continue;
    if (mediumWeights[m] > best) {
      best = mediumWeights[m];
      medium = m;
    }
  }
  if (best < 0.3) medium = "mixed";
  evidence.push(
    `medium ${medium}: ${MEDIA.filter((m) => mediumWeights[m] >= 0.1)
      .sort((a, b) => mediumWeights[b] - mediumWeights[a])
      .map((m) => `${m} ${Math.round(mediumWeights[m] * 100)}%`)
      .join(", ")}`,
  );

  const { model: cornerModel, ratio } = pickCornerModel(signals, materials);
  evidence.push(
    materials && materials.shapeClass !== "none"
      ? `corners ${cornerModel}: radius ${(ratio * 100).toFixed(1)}% of side across ${materials.isolatedSubjectShare > 0 ? Math.round(materials.isolatedSubjectShare * 100) + "% isolated subjects" : "measured shapes"}`
      : `corners ${cornerModel}: inferred from ${Math.round(signals.gridLinearity * 100)}% axis-aligned edges (no isolated shapes measured)`,
  );

  const materialModel = pickMaterialModel(materials, signals);
  const gloss = clamp01(materials?.glossiness ?? 0);
  const glass = clamp01(materials?.glassiness ?? 0);
  const glow = clamp01(materials?.glow ?? 0);
  const grain = clamp01(materials?.grainNoise ?? signals.textureEnergy);
  const depth = clamp01(materials?.depth ?? signals.shadowRatio * 0.4);
  const gradientFromPalette = palette?.gradients?.length ? Math.min(1, palette.gradients.length / 3) * 0.4 : 0;
  const gradient = clamp01(Math.max(materials?.gradientShare ?? 0, gradientFromPalette));
  const flatness = clamp01(materials?.flatShare ?? 1 - signals.edgeDensity);
  const isolation = clamp01(materials?.isolatedSubjectShare ?? 0);
  const hueDiversity = clamp01(palette?.hueDiversity ?? 0);
  evidence.push(
    `finish ${materialModel}: gloss ${Math.round(gloss * 100)}, glass ${Math.round(glass * 100)}, grain ${Math.round(grain * 100)}, gradient ${Math.round(gradient * 100)}`,
  );

  const depthModel = pickDepthModel(depth, glow);
  evidence.push(`depth ${depthModel}: depth ${Math.round(depth * 100)}, glow ${Math.round(glow * 100)}`);

  const lums = input.pinLuminance ?? [];
  const darkPins = lums.filter((l) => l < 0.38).length;
  const lightPins = lums.filter((l) => l > 0.68).length;
  const bimodal = lums.length >= 4 && darkPins / lums.length >= 0.25 && lightPins / lums.length >= 0.25;
  let primaryMode: "light" | "dark";
  if (bimodal) {
    primaryMode = darkPins > lightPins || (darkPins === lightPins && signals.shadowRatio > 0.4) ? "dark" : "light";
    evidence.push(`polarity bimodal: ${darkPins} dark and ${lightPins} light pins, primary ${primaryMode}`);
  } else {
    primaryMode = input.polarity === "dark" || (input.polarity === "mixed" && input.avgLuminance < 0.5) ? "dark" : "light";
  }

  const motion = pickMotion(materialModel, medium, cornerModel);

  return {
    medium,
    mediumWeights,
    cornerModel,
    cornerRadiusRatio: Number(Math.max(0, Math.min(0.5, ratio)).toFixed(3)),
    materialModel,
    depthModel,
    motion,
    gloss: r3(gloss),
    glow: r3(glow),
    glass: r3(glass),
    gradient: r3(gradient),
    grain: r3(grain),
    depth: r3(depth),
    flatness: r3(flatness),
    hueDiversity: r3(hueDiversity),
    isolation: r3(isolation),
    bimodal,
    primaryMode,
    evidence,
  };
}
