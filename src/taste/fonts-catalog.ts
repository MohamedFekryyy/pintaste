/**
 * Curated catalog of open-licence Google Fonts families used by the typography matcher.
 *
 * Family names, upright weights, italic weights, and variable status were checked against the
 * Google Fonts family metadata (fonts.google.com/metadata/fonts). Weights list the standard
 * 100..900 instances that the css2 API serves for each family; requesting any other weight
 * from a static family makes the css2 endpoint fail, so the matcher only snaps to these.
 *
 * Style descriptors are editorial judgements on 0..1 scales:
 * - geometric: constructed, circle and line based (1) vs. calligraphic / humanist (0)
 * - contrast: stroke contrast, monolinear (0) to hairline didone (1)
 * - width: compressed (0), normal (0.5), extended (1)
 * - xHeight: small classical x-height (0) to large UI x-height (1); caps-only faces read as 1
 * - roundness: sharp, ink-trap or squarish terminals (0) to fully rounded / bubbly (1)
 * - warmth: cold, mechanical (0) to warm, hand-touched (1)
 * - technicality: literary / crafted (0) to engineered / interface (1)
 * - expressiveness: neutral workhorse (0) to loud, personality-led display (1)
 * - formality: casual / playful (0) to institutional / luxurious (1)
 * - legibility: suitability for small running text and UI copy
 */

export type FontRole = "display" | "body" | "mono";

export type FontClassification =
  | "neo-grotesk"
  | "grotesk"
  | "geometric-sans"
  | "humanist-sans"
  | "rounded-sans"
  | "squarish-techno"
  | "display-expressive"
  | "wide-extended"
  | "condensed"
  | "serif-transitional"
  | "serif-didone"
  | "serif-oldstyle"
  | "serif-soft"
  | "slab"
  | "monospace"
  | "playful";

export type FontEra = "classical" | "victorian" | "deco" | "swiss" | "70s" | "80s" | "y2k" | "contemporary";

export interface FontStyleVector {
  geometric: number;
  contrast: number;
  width: number;
  xHeight: number;
  roundness: number;
  warmth: number;
  technicality: number;
  expressiveness: number;
  formality: number;
}

export interface FontFamilyEntry {
  family: string;
  classification: FontClassification;
  era: FontEra;
  roles: FontRole[];
  /** Upright weights served by the css2 API. */
  weights: number[];
  /** Weights that also exist in italic (empty when the family has no italic). */
  italics: number[];
  variable: boolean;
  style: FontStyleVector;
  legibility: number;
  /** Families sharing a skeleton or design lineage (e.g. Plex Sans and Plex Mono). */
  superfamily?: string;
  /** Uppercase-only designs; the type voice sets display text in caps. */
  capsOnly?: boolean;
  /** Overused defaults that receive a small penalty so they never win by inertia. */
  ubiquitous?: boolean;
  /** Weak keyword hints matched against collection names and pin titles. */
  tags?: string[];
}

export const FONT_STYLE_KEYS: Array<keyof FontStyleVector> = [
  "geometric",
  "contrast",
  "width",
  "xHeight",
  "roundness",
  "warmth",
  "technicality",
  "expressiveness",
  "formality",
];

export const FONT_CATALOG: readonly FontFamilyEntry[] = [
  {
    family: "Inter", classification: "neo-grotesk", era: "contemporary", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.55, contrast: 0.05, width: 0.52, xHeight: 0.72, roundness: 0.2, warmth: 0.3, technicality: 0.7, expressiveness: 0.15, formality: 0.55 },
    legibility: 0.97, superfamily: "inter", ubiquitous: true, tags: ["ui", "interface", "product", "saas"],
  },
  {
    family: "Inter Tight", classification: "neo-grotesk", era: "contemporary", roles: ["display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.55, contrast: 0.05, width: 0.42, xHeight: 0.72, roundness: 0.2, warmth: 0.28, technicality: 0.72, expressiveness: 0.25, formality: 0.55 },
    legibility: 0.8, superfamily: "inter", ubiquitous: true, tags: ["ui", "product", "dashboard"],
  },
  {
    family: "Geist", classification: "neo-grotesk", era: "contemporary", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.62, contrast: 0.04, width: 0.5, xHeight: 0.7, roundness: 0.18, warmth: 0.25, technicality: 0.82, expressiveness: 0.2, formality: 0.55 },
    legibility: 0.92, superfamily: "geist", tags: ["developer", "dev", "code", "saas", "vercel"],
  },
  {
    family: "Hanken Grotesk", classification: "grotesk", era: "contemporary", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.55, contrast: 0.06, width: 0.5, xHeight: 0.66, roundness: 0.25, warmth: 0.45, technicality: 0.5, expressiveness: 0.25, formality: 0.5 },
    legibility: 0.9,
  },
  {
    family: "Schibsted Grotesk", classification: "grotesk", era: "contemporary", roles: ["display", "body"],
    weights: [400, 500, 600, 700, 800, 900], italics: [400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.45, contrast: 0.1, width: 0.5, xHeight: 0.66, roundness: 0.2, warmth: 0.5, technicality: 0.45, expressiveness: 0.35, formality: 0.55 },
    legibility: 0.9, tags: ["news", "editorial", "journal"],
  },
  {
    family: "Instrument Sans", classification: "neo-grotesk", era: "contemporary", roles: ["display", "body"],
    weights: [400, 500, 600, 700], italics: [400, 500, 600, 700], variable: true,
    style: { geometric: 0.55, contrast: 0.08, width: 0.48, xHeight: 0.68, roundness: 0.2, warmth: 0.4, technicality: 0.55, expressiveness: 0.3, formality: 0.6 },
    legibility: 0.9, superfamily: "instrument", tags: ["studio", "portfolio"],
  },
  {
    family: "Archivo", classification: "grotesk", era: "contemporary", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.5, contrast: 0.08, width: 0.55, xHeight: 0.65, roundness: 0.15, warmth: 0.4, technicality: 0.55, expressiveness: 0.4, formality: 0.5 },
    legibility: 0.88, superfamily: "archivo", tags: ["poster", "sport"],
  },
  {
    family: "Public Sans", classification: "neo-grotesk", era: "swiss", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.55, contrast: 0.05, width: 0.52, xHeight: 0.66, roundness: 0.2, warmth: 0.35, technicality: 0.55, expressiveness: 0.1, formality: 0.6 },
    legibility: 0.93, tags: ["civic", "government", "neutral"],
  },
  {
    family: "Work Sans", classification: "grotesk", era: "contemporary", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.55, contrast: 0.05, width: 0.55, xHeight: 0.64, roundness: 0.25, warmth: 0.5, technicality: 0.45, expressiveness: 0.3, formality: 0.45 },
    legibility: 0.88,
  },
  {
    family: "Familjen Grotesk", classification: "grotesk", era: "contemporary", roles: ["display", "body"],
    weights: [400, 500, 600, 700], italics: [400, 500, 600, 700], variable: true,
    style: { geometric: 0.4, contrast: 0.15, width: 0.48, xHeight: 0.66, roundness: 0.2, warmth: 0.55, technicality: 0.4, expressiveness: 0.5, formality: 0.45 },
    legibility: 0.82,
  },
  {
    family: "Bricolage Grotesque", classification: "display-expressive", era: "contemporary", roles: ["display"],
    weights: [200, 300, 400, 500, 600, 700, 800], italics: [], variable: true,
    style: { geometric: 0.35, contrast: 0.15, width: 0.55, xHeight: 0.7, roundness: 0.3, warmth: 0.65, technicality: 0.3, expressiveness: 0.75, formality: 0.3 },
    legibility: 0.75, tags: ["indie", "zine", "quirky", "brand"],
  },
  {
    family: "Host Grotesk", classification: "neo-grotesk", era: "contemporary", roles: ["display", "body"],
    weights: [300, 400, 500, 600, 700, 800], italics: [300, 400, 500, 600, 700, 800], variable: true,
    style: { geometric: 0.6, contrast: 0.04, width: 0.5, xHeight: 0.7, roundness: 0.22, warmth: 0.4, technicality: 0.6, expressiveness: 0.25, formality: 0.5 },
    legibility: 0.9,
  },
  {
    family: "Funnel Display", classification: "display-expressive", era: "contemporary", roles: ["display"],
    weights: [300, 400, 500, 600, 700, 800], italics: [], variable: true,
    style: { geometric: 0.55, contrast: 0.1, width: 0.5, xHeight: 0.72, roundness: 0.35, warmth: 0.45, technicality: 0.5, expressiveness: 0.7, formality: 0.35 },
    legibility: 0.6, superfamily: "funnel", tags: ["brand", "startup"],
  },
  {
    family: "Funnel Sans", classification: "neo-grotesk", era: "contemporary", roles: ["display", "body"],
    weights: [300, 400, 500, 600, 700, 800], italics: [300, 400, 500, 600, 700, 800], variable: true,
    style: { geometric: 0.55, contrast: 0.05, width: 0.5, xHeight: 0.72, roundness: 0.3, warmth: 0.45, technicality: 0.55, expressiveness: 0.3, formality: 0.5 },
    legibility: 0.9, superfamily: "funnel",
  },
  {
    family: "Onest", classification: "neo-grotesk", era: "contemporary", roles: ["body", "display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [], variable: true,
    style: { geometric: 0.6, contrast: 0.04, width: 0.52, xHeight: 0.72, roundness: 0.3, warmth: 0.4, technicality: 0.6, expressiveness: 0.2, formality: 0.5 },
    legibility: 0.92,
  },
  {
    family: "Golos Text", classification: "neo-grotesk", era: "contemporary", roles: ["body"],
    weights: [400, 500, 600, 700, 800, 900], italics: [], variable: true,
    style: { geometric: 0.55, contrast: 0.05, width: 0.52, xHeight: 0.72, roundness: 0.25, warmth: 0.4, technicality: 0.55, expressiveness: 0.15, formality: 0.55 },
    legibility: 0.94,
  },
  {
    family: "Albert Sans", classification: "geometric-sans", era: "swiss", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.7, contrast: 0.05, width: 0.5, xHeight: 0.68, roundness: 0.3, warmth: 0.45, technicality: 0.5, expressiveness: 0.3, formality: 0.5 },
    legibility: 0.9, tags: ["scandinavian", "nordic", "minimal"],
  },
  {
    family: "Figtree", classification: "geometric-sans", era: "contemporary", roles: ["body", "display"],
    weights: [300, 400, 500, 600, 700, 800, 900], italics: [300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.7, contrast: 0.04, width: 0.52, xHeight: 0.7, roundness: 0.4, warmth: 0.55, technicality: 0.4, expressiveness: 0.3, formality: 0.4 },
    legibility: 0.92, tags: ["friendly", "app"],
  },
  {
    family: "Manrope", classification: "grotesk", era: "contemporary", roles: ["display", "body"],
    weights: [200, 300, 400, 500, 600, 700, 800], italics: [], variable: true,
    style: { geometric: 0.7, contrast: 0.04, width: 0.52, xHeight: 0.72, roundness: 0.3, warmth: 0.35, technicality: 0.7, expressiveness: 0.3, formality: 0.5 },
    legibility: 0.88, tags: ["fintech", "crypto", "app"],
  },
  {
    family: "Space Grotesk", classification: "grotesk", era: "80s", roles: ["display"],
    weights: [300, 400, 500, 600, 700], italics: [], variable: true,
    style: { geometric: 0.6, contrast: 0.05, width: 0.52, xHeight: 0.7, roundness: 0.3, warmth: 0.35, technicality: 0.75, expressiveness: 0.55, formality: 0.4 },
    legibility: 0.78, ubiquitous: true, tags: ["tech", "space"],
  },
  {
    family: "Darker Grotesque", classification: "grotesk", era: "contemporary", roles: ["display"],
    weights: [300, 400, 500, 600, 700, 800, 900], italics: [], variable: true,
    style: { geometric: 0.4, contrast: 0.15, width: 0.38, xHeight: 0.6, roundness: 0.2, warmth: 0.5, technicality: 0.4, expressiveness: 0.65, formality: 0.45 },
    legibility: 0.5,
  },
  {
    family: "Mona Sans", classification: "grotesk", era: "contemporary", roles: ["display", "body"],
    weights: [200, 300, 400, 500, 600, 700, 800, 900], italics: [200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.55, contrast: 0.06, width: 0.55, xHeight: 0.7, roundness: 0.25, warmth: 0.4, technicality: 0.65, expressiveness: 0.45, formality: 0.5 },
    legibility: 0.88, superfamily: "mona", tags: ["developer", "github"],
  },
  {
    family: "Hubot Sans", classification: "squarish-techno", era: "contemporary", roles: ["display"],
    weights: [200, 300, 400, 500, 600, 700, 800, 900], italics: [200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.75, contrast: 0.04, width: 0.6, xHeight: 0.72, roundness: 0.1, warmth: 0.25, technicality: 0.85, expressiveness: 0.6, formality: 0.4 },
    legibility: 0.7, superfamily: "mona", tags: ["robot", "mecha", "tech"],
  },
  {
    family: "Libre Franklin", classification: "grotesk", era: "swiss", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.5, contrast: 0.08, width: 0.52, xHeight: 0.65, roundness: 0.2, warmth: 0.5, technicality: 0.4, expressiveness: 0.3, formality: 0.6 },
    legibility: 0.9, tags: ["newspaper", "american"],
  },
  {
    family: "Chivo", classification: "grotesk", era: "contemporary", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.5, contrast: 0.08, width: 0.52, xHeight: 0.68, roundness: 0.2, warmth: 0.45, technicality: 0.5, expressiveness: 0.45, formality: 0.45 },
    legibility: 0.85, superfamily: "chivo",
  },
  {
    family: "Reddit Sans", classification: "neo-grotesk", era: "contemporary", roles: ["body", "display"],
    weights: [200, 300, 400, 500, 600, 700, 800, 900], italics: [200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.55, contrast: 0.05, width: 0.5, xHeight: 0.72, roundness: 0.3, warmth: 0.45, technicality: 0.55, expressiveness: 0.2, formality: 0.45 },
    legibility: 0.92, superfamily: "reddit", tags: ["community"],
  },
  {
    family: "Radio Canada Big", classification: "grotesk", era: "contemporary", roles: ["display", "body"],
    weights: [400, 500, 600, 700], italics: [400, 500, 600, 700], variable: true,
    style: { geometric: 0.45, contrast: 0.08, width: 0.5, xHeight: 0.66, roundness: 0.35, warmth: 0.6, technicality: 0.35, expressiveness: 0.4, formality: 0.4 },
    legibility: 0.88,
  },
  {
    family: "Wix Madefor Display", classification: "neo-grotesk", era: "contemporary", roles: ["display"],
    weights: [400, 500, 600, 700, 800], italics: [], variable: true,
    style: { geometric: 0.55, contrast: 0.05, width: 0.5, xHeight: 0.7, roundness: 0.3, warmth: 0.45, technicality: 0.55, expressiveness: 0.35, formality: 0.5 },
    legibility: 0.8, superfamily: "wix",
  },
  {
    family: "Wix Madefor Text", classification: "neo-grotesk", era: "contemporary", roles: ["body"],
    weights: [400, 500, 600, 700, 800], italics: [400, 500, 600, 700, 800], variable: true,
    style: { geometric: 0.55, contrast: 0.05, width: 0.5, xHeight: 0.72, roundness: 0.3, warmth: 0.45, technicality: 0.55, expressiveness: 0.2, formality: 0.5 },
    legibility: 0.94, superfamily: "wix",
  },
  {
    family: "Epilogue", classification: "grotesk", era: "contemporary", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.55, contrast: 0.08, width: 0.55, xHeight: 0.66, roundness: 0.2, warmth: 0.45, technicality: 0.5, expressiveness: 0.55, formality: 0.4 },
    legibility: 0.82,
  },
  {
    family: "Be Vietnam Pro", classification: "neo-grotesk", era: "contemporary", roles: ["body", "display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: false,
    style: { geometric: 0.6, contrast: 0.05, width: 0.52, xHeight: 0.7, roundness: 0.3, warmth: 0.45, technicality: 0.55, expressiveness: 0.25, formality: 0.5 },
    legibility: 0.9,
  },
  {
    family: "Sofia Sans", classification: "humanist-sans", era: "contemporary", roles: ["body", "display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.45, contrast: 0.06, width: 0.48, xHeight: 0.68, roundness: 0.3, warmth: 0.5, technicality: 0.45, expressiveness: 0.3, formality: 0.5 },
    legibility: 0.9, superfamily: "sofia",
  },
  {
    family: "Spline Sans", classification: "grotesk", era: "contemporary", roles: ["display", "body"],
    weights: [300, 400, 500, 600, 700], italics: [], variable: true,
    style: { geometric: 0.6, contrast: 0.05, width: 0.52, xHeight: 0.7, roundness: 0.3, warmth: 0.4, technicality: 0.6, expressiveness: 0.35, formality: 0.45 },
    legibility: 0.85, superfamily: "spline",
  },
  {
    family: "DM Sans", classification: "geometric-sans", era: "contemporary", roles: ["body", "display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.75, contrast: 0.05, width: 0.5, xHeight: 0.66, roundness: 0.4, warmth: 0.45, technicality: 0.45, expressiveness: 0.25, formality: 0.45 },
    legibility: 0.9, superfamily: "dm", ubiquitous: true,
  },
  {
    family: "Plus Jakarta Sans", classification: "geometric-sans", era: "contemporary", roles: ["body", "display"],
    weights: [200, 300, 400, 500, 600, 700, 800], italics: [200, 300, 400, 500, 600, 700, 800], variable: true,
    style: { geometric: 0.72, contrast: 0.05, width: 0.52, xHeight: 0.7, roundness: 0.4, warmth: 0.5, technicality: 0.45, expressiveness: 0.3, formality: 0.45 },
    legibility: 0.9, ubiquitous: true,
  },
  {
    family: "Outfit", classification: "geometric-sans", era: "contemporary", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [], variable: true,
    style: { geometric: 0.9, contrast: 0.03, width: 0.52, xHeight: 0.7, roundness: 0.55, warmth: 0.5, technicality: 0.45, expressiveness: 0.4, formality: 0.4 },
    legibility: 0.82, tags: ["brand", "startup"],
  },
  {
    family: "Urbanist", classification: "geometric-sans", era: "contemporary", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.9, contrast: 0.03, width: 0.5, xHeight: 0.66, roundness: 0.45, warmth: 0.4, technicality: 0.55, expressiveness: 0.4, formality: 0.5 },
    legibility: 0.8, tags: ["urban", "architecture"],
  },
  {
    family: "Sora", classification: "geometric-sans", era: "y2k", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800], italics: [], variable: true,
    style: { geometric: 0.8, contrast: 0.03, width: 0.62, xHeight: 0.75, roundness: 0.4, warmth: 0.35, technicality: 0.7, expressiveness: 0.45, formality: 0.45 },
    legibility: 0.82, tags: ["web3", "crypto", "future"],
  },
  {
    family: "Lexend", classification: "geometric-sans", era: "contemporary", roles: ["body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [], variable: true,
    style: { geometric: 0.75, contrast: 0.03, width: 0.58, xHeight: 0.75, roundness: 0.45, warmth: 0.5, technicality: 0.45, expressiveness: 0.2, formality: 0.4 },
    legibility: 0.95, tags: ["education", "reading"],
  },
  {
    family: "Poppins", classification: "geometric-sans", era: "contemporary", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: false,
    style: { geometric: 0.92, contrast: 0.03, width: 0.58, xHeight: 0.7, roundness: 0.55, warmth: 0.5, technicality: 0.4, expressiveness: 0.35, formality: 0.4 },
    legibility: 0.82, ubiquitous: true,
  },
  {
    family: "Montserrat", classification: "geometric-sans", era: "contemporary", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.85, contrast: 0.03, width: 0.62, xHeight: 0.68, roundness: 0.45, warmth: 0.45, technicality: 0.45, expressiveness: 0.4, formality: 0.5 },
    legibility: 0.82, ubiquitous: true,
  },
  {
    family: "Jost", classification: "geometric-sans", era: "swiss", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.95, contrast: 0.04, width: 0.48, xHeight: 0.55, roundness: 0.5, warmth: 0.45, technicality: 0.45, expressiveness: 0.45, formality: 0.6 },
    legibility: 0.82, tags: ["bauhaus", "futura", "modernist"],
  },
  {
    family: "Kumbh Sans", classification: "geometric-sans", era: "contemporary", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [], variable: true,
    style: { geometric: 0.85, contrast: 0.03, width: 0.52, xHeight: 0.68, roundness: 0.45, warmth: 0.45, technicality: 0.5, expressiveness: 0.4, formality: 0.45 },
    legibility: 0.82,
  },
  {
    family: "Red Hat Display", classification: "geometric-sans", era: "contemporary", roles: ["display"],
    weights: [300, 400, 500, 600, 700, 800, 900], italics: [300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.7, contrast: 0.05, width: 0.52, xHeight: 0.66, roundness: 0.35, warmth: 0.5, technicality: 0.5, expressiveness: 0.45, formality: 0.5 },
    legibility: 0.78, superfamily: "redhat",
  },
  {
    family: "Red Hat Text", classification: "geometric-sans", era: "contemporary", roles: ["body"],
    weights: [300, 400, 500, 600, 700], italics: [300, 400, 500, 600, 700], variable: true,
    style: { geometric: 0.7, contrast: 0.05, width: 0.52, xHeight: 0.68, roundness: 0.35, warmth: 0.5, technicality: 0.5, expressiveness: 0.25, formality: 0.5 },
    legibility: 0.9, superfamily: "redhat",
  },
  {
    family: "Questrial", classification: "geometric-sans", era: "swiss", roles: ["body", "display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.85, contrast: 0.03, width: 0.52, xHeight: 0.66, roundness: 0.5, warmth: 0.45, technicality: 0.4, expressiveness: 0.25, formality: 0.45 },
    legibility: 0.82, tags: ["clean", "minimal"],
  },
  {
    family: "Josefin Sans", classification: "geometric-sans", era: "deco", roles: ["display"],
    weights: [100, 200, 300, 400, 500, 600, 700], italics: [100, 200, 300, 400, 500, 600, 700], variable: true,
    style: { geometric: 0.9, contrast: 0.08, width: 0.5, xHeight: 0.4, roundness: 0.4, warmth: 0.5, technicality: 0.35, expressiveness: 0.55, formality: 0.65 },
    legibility: 0.6, superfamily: "josefin", tags: ["vintage", "1920s", "elegant", "deco"],
  },
  {
    family: "Tenor Sans", classification: "humanist-sans", era: "classical", roles: ["display", "body"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.5, contrast: 0.2, width: 0.55, xHeight: 0.55, roundness: 0.25, warmth: 0.55, technicality: 0.25, expressiveness: 0.45, formality: 0.75 },
    legibility: 0.75, tags: ["fashion", "beauty", "boutique"],
  },
  {
    family: "Source Sans 3", classification: "humanist-sans", era: "contemporary", roles: ["body"],
    weights: [200, 300, 400, 500, 600, 700, 800, 900], italics: [200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.3, contrast: 0.08, width: 0.48, xHeight: 0.6, roundness: 0.25, warmth: 0.5, technicality: 0.45, expressiveness: 0.1, formality: 0.55 },
    legibility: 0.95, tags: ["docs", "reading"],
  },
  {
    family: "Fira Sans", classification: "humanist-sans", era: "contemporary", roles: ["body", "display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: false,
    style: { geometric: 0.3, contrast: 0.08, width: 0.48, xHeight: 0.66, roundness: 0.3, warmth: 0.5, technicality: 0.6, expressiveness: 0.25, formality: 0.45 },
    legibility: 0.9, superfamily: "fira",
  },
  {
    family: "IBM Plex Sans", classification: "grotesk", era: "contemporary", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700], italics: [100, 200, 300, 400, 500, 600, 700], variable: true,
    style: { geometric: 0.45, contrast: 0.08, width: 0.5, xHeight: 0.66, roundness: 0.2, warmth: 0.4, technicality: 0.75, expressiveness: 0.35, formality: 0.6 },
    legibility: 0.92, superfamily: "plex", tags: ["engineering", "corporate", "ibm"],
  },
  {
    family: "Nunito Sans", classification: "humanist-sans", era: "contemporary", roles: ["body"],
    weights: [200, 300, 400, 500, 600, 700, 800, 900], italics: [200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.6, contrast: 0.04, width: 0.5, xHeight: 0.66, roundness: 0.5, warmth: 0.6, technicality: 0.35, expressiveness: 0.2, formality: 0.4 },
    legibility: 0.92, superfamily: "nunito",
  },
  {
    family: "Mulish", classification: "geometric-sans", era: "contemporary", roles: ["body"],
    weights: [200, 300, 400, 500, 600, 700, 800, 900], italics: [200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.75, contrast: 0.03, width: 0.52, xHeight: 0.62, roundness: 0.45, warmth: 0.5, technicality: 0.35, expressiveness: 0.15, formality: 0.45 },
    legibility: 0.9,
  },
  {
    family: "Commissioner", classification: "humanist-sans", era: "contemporary", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [], variable: true,
    style: { geometric: 0.4, contrast: 0.1, width: 0.5, xHeight: 0.66, roundness: 0.3, warmth: 0.6, technicality: 0.4, expressiveness: 0.45, formality: 0.5 },
    legibility: 0.88,
  },
  {
    family: "Atkinson Hyperlegible Next", classification: "humanist-sans", era: "contemporary", roles: ["body"],
    weights: [200, 300, 400, 500, 600, 700, 800], italics: [200, 300, 400, 500, 600, 700, 800], variable: true,
    style: { geometric: 0.45, contrast: 0.06, width: 0.52, xHeight: 0.7, roundness: 0.3, warmth: 0.5, technicality: 0.5, expressiveness: 0.3, formality: 0.45 },
    legibility: 0.98, tags: ["accessible", "accessibility"],
  },
  {
    family: "Alegreya Sans", classification: "humanist-sans", era: "classical", roles: ["body", "display"],
    weights: [100, 300, 400, 500, 700, 800, 900], italics: [100, 300, 400, 500, 700, 800, 900], variable: false,
    style: { geometric: 0.15, contrast: 0.15, width: 0.45, xHeight: 0.55, roundness: 0.3, warmth: 0.8, technicality: 0.2, expressiveness: 0.45, formality: 0.55 },
    legibility: 0.88, superfamily: "alegreya", tags: ["literary", "poetry", "books"],
  },
  {
    family: "Karla", classification: "grotesk", era: "contemporary", roles: ["body", "display"],
    weights: [200, 300, 400, 500, 600, 700, 800], italics: [200, 300, 400, 500, 600, 700, 800], variable: true,
    style: { geometric: 0.5, contrast: 0.05, width: 0.5, xHeight: 0.66, roundness: 0.3, warmth: 0.6, technicality: 0.4, expressiveness: 0.4, formality: 0.35 },
    legibility: 0.88,
  },
  {
    family: "Barlow", classification: "grotesk", era: "contemporary", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: false,
    style: { geometric: 0.6, contrast: 0.04, width: 0.48, xHeight: 0.66, roundness: 0.45, warmth: 0.45, technicality: 0.6, expressiveness: 0.35, formality: 0.4 },
    legibility: 0.86, superfamily: "barlow", tags: ["transport", "signage"],
  },
  {
    family: "Nunito", classification: "rounded-sans", era: "contemporary", roles: ["display", "body"],
    weights: [200, 300, 400, 500, 600, 700, 800, 900], italics: [200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.7, contrast: 0.03, width: 0.52, xHeight: 0.66, roundness: 0.9, warmth: 0.75, technicality: 0.2, expressiveness: 0.45, formality: 0.2 },
    legibility: 0.88, superfamily: "nunito", tags: ["friendly", "kids", "soft"],
  },
  {
    family: "Quicksand", classification: "rounded-sans", era: "y2k", roles: ["display", "body"],
    weights: [300, 400, 500, 600, 700], italics: [], variable: true,
    style: { geometric: 0.9, contrast: 0.02, width: 0.52, xHeight: 0.62, roundness: 0.9, warmth: 0.6, technicality: 0.3, expressiveness: 0.45, formality: 0.3 },
    legibility: 0.72, tags: ["soft", "pastel", "cute"],
  },
  {
    family: "M PLUS Rounded 1c", classification: "rounded-sans", era: "contemporary", roles: ["body", "display"],
    weights: [100, 300, 400, 500, 700, 800, 900], italics: [], variable: false,
    style: { geometric: 0.6, contrast: 0.03, width: 0.52, xHeight: 0.68, roundness: 0.88, warmth: 0.6, technicality: 0.4, expressiveness: 0.35, formality: 0.35 },
    legibility: 0.86, tags: ["japan", "kawaii", "soft"],
  },
  {
    family: "Varela Round", classification: "rounded-sans", era: "contemporary", roles: ["body", "display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.75, contrast: 0.03, width: 0.55, xHeight: 0.68, roundness: 0.9, warmth: 0.6, technicality: 0.35, expressiveness: 0.3, formality: 0.35 },
    legibility: 0.84, tags: ["soft", "app"],
  },
  {
    family: "Baloo 2", classification: "playful", era: "contemporary", roles: ["display"],
    weights: [400, 500, 600, 700, 800], italics: [], variable: true,
    style: { geometric: 0.6, contrast: 0.05, width: 0.55, xHeight: 0.7, roundness: 0.95, warmth: 0.85, technicality: 0.1, expressiveness: 0.75, formality: 0.1 },
    legibility: 0.7, tags: ["kids", "fun", "toy"],
  },
  {
    family: "Fredoka", classification: "rounded-sans", era: "contemporary", roles: ["display", "body"],
    weights: [300, 400, 500, 600, 700], italics: [], variable: true,
    style: { geometric: 0.75, contrast: 0.03, width: 0.55, xHeight: 0.7, roundness: 1, warmth: 0.8, technicality: 0.15, expressiveness: 0.7, formality: 0.15 },
    legibility: 0.75, tags: ["kids", "fun", "bubbly", "candy"],
  },
  {
    family: "Comfortaa", classification: "rounded-sans", era: "y2k", roles: ["display"],
    weights: [300, 400, 500, 600, 700], italics: [], variable: true,
    style: { geometric: 0.95, contrast: 0.02, width: 0.58, xHeight: 0.6, roundness: 0.95, warmth: 0.55, technicality: 0.4, expressiveness: 0.6, formality: 0.25 },
    legibility: 0.6, tags: ["y2k", "pastel", "bubble"],
  },
  {
    family: "Rubik", classification: "rounded-sans", era: "contemporary", roles: ["display", "body"],
    weights: [300, 400, 500, 600, 700, 800, 900], italics: [300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.7, contrast: 0.04, width: 0.55, xHeight: 0.7, roundness: 0.65, warmth: 0.6, technicality: 0.5, expressiveness: 0.4, formality: 0.35 },
    legibility: 0.86, tags: ["app", "game"],
  },
  {
    family: "Chakra Petch", classification: "squarish-techno", era: "80s", roles: ["display"],
    weights: [300, 400, 500, 600, 700], italics: [300, 400, 500, 600, 700], variable: false,
    style: { geometric: 0.75, contrast: 0.05, width: 0.55, xHeight: 0.7, roundness: 0.05, warmth: 0.3, technicality: 0.9, expressiveness: 0.7, formality: 0.35 },
    legibility: 0.6, tags: ["cyber", "cyberpunk", "hud", "mecha", "gaming"],
  },
  {
    family: "Orbitron", classification: "squarish-techno", era: "y2k", roles: ["display"],
    weights: [400, 500, 600, 700, 800, 900], italics: [], variable: true,
    style: { geometric: 0.95, contrast: 0.02, width: 0.9, xHeight: 0.75, roundness: 0.2, warmth: 0.2, technicality: 1, expressiveness: 0.85, formality: 0.3 },
    legibility: 0.35, tags: ["sci-fi", "space", "future", "futuristic", "cyber"],
  },
  {
    family: "Michroma", classification: "wide-extended", era: "70s", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.9, contrast: 0.03, width: 1, xHeight: 0.75, roundness: 0.3, warmth: 0.25, technicality: 0.9, expressiveness: 0.8, formality: 0.45 },
    legibility: 0.35, capsOnly: true, tags: ["space", "automotive", "racing", "futuristic"],
  },
  {
    family: "Tomorrow", classification: "squarish-techno", era: "contemporary", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: false,
    style: { geometric: 0.8, contrast: 0.04, width: 0.55, xHeight: 0.7, roundness: 0.15, warmth: 0.3, technicality: 0.9, expressiveness: 0.5, formality: 0.4 },
    legibility: 0.72, tags: ["tech", "hardware"],
  },
  {
    family: "Oxanium", classification: "squarish-techno", era: "80s", roles: ["display"],
    weights: [200, 300, 400, 500, 600, 700, 800], italics: [], variable: true,
    style: { geometric: 0.85, contrast: 0.03, width: 0.55, xHeight: 0.72, roundness: 0.05, warmth: 0.25, technicality: 0.95, expressiveness: 0.7, formality: 0.3 },
    legibility: 0.55, tags: ["gaming", "esports", "cyber"],
  },
  {
    family: "Rajdhani", classification: "squarish-techno", era: "80s", roles: ["display"],
    weights: [300, 400, 500, 600, 700], italics: [], variable: false,
    style: { geometric: 0.8, contrast: 0.05, width: 0.38, xHeight: 0.6, roundness: 0.2, warmth: 0.3, technicality: 0.85, expressiveness: 0.55, formality: 0.4 },
    legibility: 0.55, tags: ["hud", "interface", "tech"],
  },
  {
    family: "Saira", classification: "squarish-techno", era: "contemporary", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.75, contrast: 0.03, width: 0.55, xHeight: 0.7, roundness: 0.2, warmth: 0.35, technicality: 0.8, expressiveness: 0.45, formality: 0.4 },
    legibility: 0.8, superfamily: "saira", tags: ["motorsport", "sport"],
  },
  {
    family: "Exo 2", classification: "squarish-techno", era: "y2k", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.75, contrast: 0.04, width: 0.55, xHeight: 0.7, roundness: 0.25, warmth: 0.35, technicality: 0.85, expressiveness: 0.55, formality: 0.35 },
    legibility: 0.75, tags: ["sci-fi", "game"],
  },
  {
    family: "Audiowide", classification: "squarish-techno", era: "y2k", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.9, contrast: 0.02, width: 0.8, xHeight: 0.75, roundness: 0.55, warmth: 0.35, technicality: 0.9, expressiveness: 0.85, formality: 0.2 },
    legibility: 0.35, tags: ["y2k", "racing", "arcade", "synthwave"],
  },
  {
    family: "Share Tech", classification: "squarish-techno", era: "80s", roles: ["display", "body"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.7, contrast: 0.03, width: 0.45, xHeight: 0.66, roundness: 0.15, warmth: 0.3, technicality: 0.9, expressiveness: 0.4, formality: 0.4 },
    legibility: 0.7, superfamily: "sharetech",
  },
  {
    family: "Bai Jamjuree", classification: "squarish-techno", era: "contemporary", roles: ["display", "body"],
    weights: [200, 300, 400, 500, 600, 700], italics: [200, 300, 400, 500, 600, 700], variable: false,
    style: { geometric: 0.65, contrast: 0.05, width: 0.52, xHeight: 0.7, roundness: 0.2, warmth: 0.4, technicality: 0.75, expressiveness: 0.45, formality: 0.45 },
    legibility: 0.8,
  },
  {
    family: "Doto", classification: "squarish-techno", era: "80s", roles: ["display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [], variable: true,
    style: { geometric: 0.9, contrast: 0, width: 0.6, xHeight: 0.7, roundness: 0.45, warmth: 0.3, technicality: 0.95, expressiveness: 0.9, formality: 0.15 },
    legibility: 0.25, tags: ["dot", "matrix", "led", "display", "retro"],
  },
  {
    family: "Pixelify Sans", classification: "playful", era: "80s", roles: ["display"],
    weights: [400, 500, 600, 700], italics: [], variable: true,
    style: { geometric: 0.9, contrast: 0, width: 0.6, xHeight: 0.75, roundness: 0, warmth: 0.4, technicality: 0.9, expressiveness: 0.9, formality: 0.1 },
    legibility: 0.35, tags: ["pixel", "8bit", "arcade", "game", "retro"],
  },
  {
    family: "Climate Crisis", classification: "display-expressive", era: "contemporary", roles: ["display"],
    weights: [400], italics: [], variable: true,
    style: { geometric: 0.7, contrast: 0.1, width: 0.85, xHeight: 0.7, roundness: 0.3, warmth: 0.5, technicality: 0.35, expressiveness: 0.95, formality: 0.2 },
    legibility: 0.3, tags: ["activism", "climate", "bold", "poster"],
  },
  {
    family: "Rubik Mono One", classification: "wide-extended", era: "80s", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.8, contrast: 0.03, width: 0.95, xHeight: 0.8, roundness: 0.35, warmth: 0.45, technicality: 0.55, expressiveness: 0.85, formality: 0.2 },
    legibility: 0.3, capsOnly: true, tags: ["brutal", "poster", "bold"],
  },
  {
    family: "Bungee", classification: "display-expressive", era: "contemporary", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.8, contrast: 0.05, width: 0.7, xHeight: 0.8, roundness: 0.3, warmth: 0.5, technicality: 0.5, expressiveness: 0.9, formality: 0.15 },
    legibility: 0.3, capsOnly: true, tags: ["street", "urban", "signage"],
  },
  {
    family: "Righteous", classification: "display-expressive", era: "deco", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.9, contrast: 0.03, width: 0.6, xHeight: 0.7, roundness: 0.55, warmth: 0.5, technicality: 0.5, expressiveness: 0.8, formality: 0.2 },
    legibility: 0.45, tags: ["retro", "diner", "arcade"],
  },
  {
    family: "Shrikhand", classification: "playful", era: "70s", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.3, contrast: 0.4, width: 0.7, xHeight: 0.65, roundness: 0.8, warmth: 0.95, technicality: 0.05, expressiveness: 0.95, formality: 0.1 },
    legibility: 0.3, tags: ["groovy", "retro", "70s", "disco"],
  },
  {
    family: "Gloock", classification: "serif-didone", era: "contemporary", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.3, contrast: 0.85, width: 0.55, xHeight: 0.55, roundness: 0.25, warmth: 0.55, technicality: 0.15, expressiveness: 0.6, formality: 0.75 },
    legibility: 0.4, tags: ["editorial", "fashion", "magazine"],
  },
  {
    family: "Bagel Fat One", classification: "playful", era: "contemporary", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.7, contrast: 0.05, width: 0.7, xHeight: 0.7, roundness: 1, warmth: 0.8, technicality: 0.1, expressiveness: 0.95, formality: 0.05 },
    legibility: 0.3, tags: ["kawaii", "cute", "candy", "toy"],
  },
  {
    family: "Dela Gothic One", classification: "wide-extended", era: "contemporary", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.75, contrast: 0.1, width: 0.85, xHeight: 0.75, roundness: 0.1, warmth: 0.4, technicality: 0.6, expressiveness: 0.85, formality: 0.3 },
    legibility: 0.3, tags: ["anime", "manga", "poster", "japan"],
  },
  {
    family: "Krona One", classification: "wide-extended", era: "swiss", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.85, contrast: 0.03, width: 0.95, xHeight: 0.72, roundness: 0.3, warmth: 0.4, technicality: 0.65, expressiveness: 0.7, formality: 0.45 },
    legibility: 0.4,
  },
  {
    family: "Lexend Zetta", classification: "wide-extended", era: "contemporary", roles: ["display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [], variable: true,
    style: { geometric: 0.8, contrast: 0.03, width: 0.95, xHeight: 0.75, roundness: 0.45, warmth: 0.45, technicality: 0.6, expressiveness: 0.55, formality: 0.5 },
    legibility: 0.55,
  },
  {
    family: "Anton", classification: "condensed", era: "swiss", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.55, contrast: 0.05, width: 0.15, xHeight: 0.8, roundness: 0.1, warmth: 0.45, technicality: 0.45, expressiveness: 0.75, formality: 0.35 },
    legibility: 0.3, tags: ["poster", "sport", "headline"],
  },
  {
    family: "Bebas Neue", classification: "condensed", era: "contemporary", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.6, contrast: 0.04, width: 0.2, xHeight: 0.9, roundness: 0.15, warmth: 0.4, technicality: 0.5, expressiveness: 0.6, formality: 0.45 },
    legibility: 0.35, capsOnly: true, ubiquitous: true, tags: ["poster", "headline"],
  },
  {
    family: "Archivo Black", classification: "grotesk", era: "contemporary", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.55, contrast: 0.05, width: 0.65, xHeight: 0.7, roundness: 0.1, warmth: 0.45, technicality: 0.5, expressiveness: 0.7, formality: 0.35 },
    legibility: 0.4, superfamily: "archivo", tags: ["bold", "brutal", "poster"],
  },
  {
    family: "Tilt Warp", classification: "playful", era: "contemporary", roles: ["display"],
    weights: [400], italics: [], variable: true,
    style: { geometric: 0.7, contrast: 0.05, width: 0.65, xHeight: 0.72, roundness: 0.7, warmth: 0.65, technicality: 0.3, expressiveness: 0.9, formality: 0.1 },
    legibility: 0.35, tags: ["3d", "toy", "playful"],
  },
  {
    family: "Caprasimo", classification: "serif-soft", era: "70s", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.3, contrast: 0.25, width: 0.65, xHeight: 0.65, roundness: 0.9, warmth: 0.95, technicality: 0.05, expressiveness: 0.85, formality: 0.2 },
    legibility: 0.4, tags: ["70s", "retro", "cooper", "groovy", "vintage"],
  },
  {
    family: "Young Serif", classification: "serif-soft", era: "70s", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.3, contrast: 0.4, width: 0.55, xHeight: 0.62, roundness: 0.55, warmth: 0.85, technicality: 0.1, expressiveness: 0.55, formality: 0.5 },
    legibility: 0.55, tags: ["vintage", "cookbook", "bakery"],
  },
  {
    family: "DynaPuff", classification: "playful", era: "contemporary", roles: ["display"],
    weights: [400, 500, 600, 700], italics: [], variable: true,
    style: { geometric: 0.65, contrast: 0.03, width: 0.6, xHeight: 0.72, roundness: 1, warmth: 0.85, technicality: 0.05, expressiveness: 0.95, formality: 0.02 },
    legibility: 0.4, tags: ["cute", "kids", "cartoon", "bubbly"],
  },
  {
    family: "Anybody", classification: "wide-extended", era: "contemporary", roles: ["display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.6, contrast: 0.05, width: 0.75, xHeight: 0.7, roundness: 0.15, warmth: 0.45, technicality: 0.6, expressiveness: 0.8, formality: 0.3 },
    legibility: 0.45, tags: ["sport", "variable", "kinetic"],
  },
  {
    family: "Syncopate", classification: "wide-extended", era: "y2k", roles: ["display"],
    weights: [400, 700], italics: [], variable: false,
    style: { geometric: 0.9, contrast: 0.03, width: 0.95, xHeight: 0.9, roundness: 0.3, warmth: 0.3, technicality: 0.75, expressiveness: 0.7, formality: 0.55 },
    legibility: 0.3, capsOnly: true, tags: ["fashion", "future", "space"],
  },
  {
    family: "Big Shoulders", classification: "condensed", era: "victorian", roles: ["display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [], variable: true,
    style: { geometric: 0.6, contrast: 0.04, width: 0.15, xHeight: 0.75, roundness: 0.1, warmth: 0.4, technicality: 0.65, expressiveness: 0.7, formality: 0.45 },
    legibility: 0.4, tags: ["industrial", "chicago", "city"],
  },
  {
    family: "Poiret One", classification: "geometric-sans", era: "deco", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.95, contrast: 0.05, width: 0.5, xHeight: 0.45, roundness: 0.5, warmth: 0.55, technicality: 0.2, expressiveness: 0.7, formality: 0.7 },
    legibility: 0.3, tags: ["deco", "gatsby", "1920s"],
  },
  {
    family: "Italiana", classification: "serif-didone", era: "deco", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.4, contrast: 0.6, width: 0.5, xHeight: 0.5, roundness: 0.2, warmth: 0.5, technicality: 0.1, expressiveness: 0.55, formality: 0.9 },
    legibility: 0.3, tags: ["fashion", "luxury", "boutique", "beauty"],
  },
  {
    family: "Abril Fatface", classification: "serif-didone", era: "victorian", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.35, contrast: 0.95, width: 0.6, xHeight: 0.6, roundness: 0.4, warmth: 0.6, technicality: 0.05, expressiveness: 0.7, formality: 0.65 },
    legibility: 0.3, tags: ["poster", "magazine", "headline"],
  },
  {
    family: "Ultra", classification: "slab", era: "victorian", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.4, contrast: 0.5, width: 0.75, xHeight: 0.65, roundness: 0.4, warmth: 0.75, technicality: 0.1, expressiveness: 0.85, formality: 0.3 },
    legibility: 0.3, tags: ["western", "woodtype", "saloon"],
  },
  {
    family: "Alfa Slab One", classification: "slab", era: "victorian", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.5, contrast: 0.2, width: 0.65, xHeight: 0.7, roundness: 0.2, warmth: 0.6, technicality: 0.3, expressiveness: 0.75, formality: 0.35 },
    legibility: 0.35, tags: ["woodtype", "poster", "bold"],
  },
  {
    family: "Lilita One", classification: "playful", era: "contemporary", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.6, contrast: 0.05, width: 0.5, xHeight: 0.7, roundness: 0.7, warmth: 0.75, technicality: 0.15, expressiveness: 0.8, formality: 0.1 },
    legibility: 0.4, tags: ["game", "fun"],
  },
  {
    family: "Cherry Bomb One", classification: "playful", era: "y2k", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.6, contrast: 0.03, width: 0.6, xHeight: 0.7, roundness: 1, warmth: 0.85, technicality: 0.05, expressiveness: 1, formality: 0 },
    legibility: 0.3, tags: ["kawaii", "cute", "candy", "pastel"],
  },
  {
    family: "Grandstander", classification: "playful", era: "contemporary", roles: ["display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.55, contrast: 0.05, width: 0.55, xHeight: 0.7, roundness: 0.85, warmth: 0.9, technicality: 0.05, expressiveness: 0.85, formality: 0.05 },
    legibility: 0.55, tags: ["kids", "school", "crayon"],
  },
  {
    family: "Playfair Display", classification: "serif-didone", era: "classical", roles: ["display"],
    weights: [400, 500, 600, 700, 800, 900], italics: [400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.3, contrast: 0.85, width: 0.55, xHeight: 0.7, roundness: 0.35, warmth: 0.6, technicality: 0.1, expressiveness: 0.55, formality: 0.8 },
    legibility: 0.5, superfamily: "playfair", ubiquitous: true, tags: ["editorial", "wedding"],
  },
  {
    family: "Bodoni Moda", classification: "serif-didone", era: "classical", roles: ["display"],
    weights: [400, 500, 600, 700, 800, 900], italics: [400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.4, contrast: 0.95, width: 0.5, xHeight: 0.5, roundness: 0.3, warmth: 0.45, technicality: 0.15, expressiveness: 0.55, formality: 0.95 },
    legibility: 0.45, tags: ["luxury", "fashion", "vogue", "haute", "couture"],
  },
  {
    family: "DM Serif Display", classification: "serif-transitional", era: "contemporary", roles: ["display"],
    weights: [400], italics: [400], variable: false,
    style: { geometric: 0.35, contrast: 0.8, width: 0.55, xHeight: 0.66, roundness: 0.4, warmth: 0.6, technicality: 0.1, expressiveness: 0.55, formality: 0.75 },
    legibility: 0.5, superfamily: "dm", tags: ["editorial"],
  },
  {
    family: "Fraunces", classification: "serif-soft", era: "70s", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.25, contrast: 0.55, width: 0.55, xHeight: 0.62, roundness: 0.7, warmth: 0.9, technicality: 0.05, expressiveness: 0.75, formality: 0.45 },
    legibility: 0.72, tags: ["organic", "ceramics", "food", "bakery", "earthy", "craft"],
  },
  {
    family: "Newsreader", classification: "serif-transitional", era: "contemporary", roles: ["display", "body"],
    weights: [200, 300, 400, 500, 600, 700, 800], italics: [200, 300, 400, 500, 600, 700, 800], variable: true,
    style: { geometric: 0.25, contrast: 0.5, width: 0.48, xHeight: 0.55, roundness: 0.3, warmth: 0.65, technicality: 0.2, expressiveness: 0.35, formality: 0.75 },
    legibility: 0.88, tags: ["news", "journal", "essay", "editorial"],
  },
  {
    family: "Libre Caslon Text", classification: "serif-oldstyle", era: "classical", roles: ["body"],
    weights: [400, 700], italics: [400], variable: false,
    style: { geometric: 0.15, contrast: 0.5, width: 0.52, xHeight: 0.5, roundness: 0.3, warmth: 0.75, technicality: 0.1, expressiveness: 0.3, formality: 0.85 },
    legibility: 0.82, superfamily: "caslon", tags: ["books", "literary"],
  },
  {
    family: "Libre Caslon Display", classification: "serif-oldstyle", era: "classical", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.15, contrast: 0.75, width: 0.5, xHeight: 0.48, roundness: 0.3, warmth: 0.7, technicality: 0.1, expressiveness: 0.45, formality: 0.9 },
    legibility: 0.4, superfamily: "caslon", tags: ["books", "literary"],
  },
  {
    family: "Cormorant Garamond", classification: "serif-oldstyle", era: "classical", roles: ["display"],
    weights: [300, 400, 500, 600, 700], italics: [300, 400, 500, 600, 700], variable: true,
    style: { geometric: 0.1, contrast: 0.75, width: 0.45, xHeight: 0.4, roundness: 0.3, warmth: 0.75, technicality: 0.05, expressiveness: 0.55, formality: 0.9 },
    legibility: 0.5, superfamily: "cormorant", tags: ["wedding", "luxury", "poetry", "romantic"],
  },
  {
    family: "EB Garamond", classification: "serif-oldstyle", era: "classical", roles: ["body", "display"],
    weights: [400, 500, 600, 700, 800], italics: [400, 500, 600, 700, 800], variable: true,
    style: { geometric: 0.1, contrast: 0.55, width: 0.48, xHeight: 0.45, roundness: 0.3, warmth: 0.8, technicality: 0.05, expressiveness: 0.4, formality: 0.9 },
    legibility: 0.8, tags: ["books", "academic", "literary"],
  },
  {
    family: "Crimson Pro", classification: "serif-oldstyle", era: "classical", roles: ["body", "display"],
    weights: [200, 300, 400, 500, 600, 700, 800, 900], italics: [200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.15, contrast: 0.5, width: 0.45, xHeight: 0.5, roundness: 0.3, warmth: 0.75, technicality: 0.1, expressiveness: 0.35, formality: 0.8 },
    legibility: 0.85, tags: ["books", "essay"],
  },
  {
    family: "Lora", classification: "serif-transitional", era: "contemporary", roles: ["body", "display"],
    weights: [400, 500, 600, 700], italics: [400, 500, 600, 700], variable: true,
    style: { geometric: 0.2, contrast: 0.45, width: 0.52, xHeight: 0.6, roundness: 0.45, warmth: 0.8, technicality: 0.1, expressiveness: 0.4, formality: 0.6 },
    legibility: 0.86, tags: ["blog", "story", "journal"],
  },
  {
    family: "Source Serif 4", classification: "serif-transitional", era: "contemporary", roles: ["body", "display"],
    weights: [200, 300, 400, 500, 600, 700, 800, 900], italics: [200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.3, contrast: 0.4, width: 0.5, xHeight: 0.6, roundness: 0.25, warmth: 0.55, technicality: 0.35, expressiveness: 0.25, formality: 0.75 },
    legibility: 0.92, tags: ["docs", "longform"],
  },
  {
    family: "Literata", classification: "serif-transitional", era: "contemporary", roles: ["body"],
    weights: [200, 300, 400, 500, 600, 700, 800, 900], italics: [200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.25, contrast: 0.35, width: 0.5, xHeight: 0.62, roundness: 0.35, warmth: 0.7, technicality: 0.25, expressiveness: 0.3, formality: 0.65 },
    legibility: 0.92, tags: ["reading", "books"],
  },
  {
    family: "Spectral", classification: "serif-transitional", era: "contemporary", roles: ["body", "display"],
    weights: [200, 300, 400, 500, 600, 700, 800], italics: [200, 300, 400, 500, 600, 700, 800], variable: false,
    style: { geometric: 0.3, contrast: 0.55, width: 0.48, xHeight: 0.52, roundness: 0.2, warmth: 0.55, technicality: 0.3, expressiveness: 0.35, formality: 0.85 },
    legibility: 0.8, tags: ["editorial", "report"],
  },
  {
    family: "Libre Baskerville", classification: "serif-transitional", era: "classical", roles: ["body", "display"],
    weights: [400, 500, 600, 700], italics: [400, 500, 600, 700], variable: true,
    style: { geometric: 0.3, contrast: 0.6, width: 0.58, xHeight: 0.6, roundness: 0.35, warmth: 0.65, technicality: 0.1, expressiveness: 0.35, formality: 0.85 },
    legibility: 0.82, tags: ["books", "classic"],
  },
  {
    family: "Merriweather", classification: "serif-transitional", era: "contemporary", roles: ["body"],
    weights: [300, 400, 500, 600, 700, 800, 900], italics: [300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.3, contrast: 0.35, width: 0.6, xHeight: 0.68, roundness: 0.3, warmth: 0.6, technicality: 0.25, expressiveness: 0.25, formality: 0.65 },
    legibility: 0.9, ubiquitous: true,
  },
  {
    family: "Brygada 1918", classification: "serif-oldstyle", era: "classical", roles: ["body", "display"],
    weights: [400, 500, 600, 700], italics: [400, 500, 600, 700], variable: true,
    style: { geometric: 0.2, contrast: 0.5, width: 0.5, xHeight: 0.55, roundness: 0.35, warmth: 0.75, technicality: 0.1, expressiveness: 0.45, formality: 0.75 },
    legibility: 0.8, tags: ["heritage", "history"],
  },
  {
    family: "Gilda Display", classification: "serif-didone", era: "classical", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.35, contrast: 0.8, width: 0.5, xHeight: 0.52, roundness: 0.3, warmth: 0.55, technicality: 0.1, expressiveness: 0.45, formality: 0.9 },
    legibility: 0.4, tags: ["luxury", "hotel", "interior"],
  },
  {
    family: "Prata", classification: "serif-didone", era: "classical", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.35, contrast: 0.9, width: 0.55, xHeight: 0.6, roundness: 0.35, warmth: 0.5, technicality: 0.1, expressiveness: 0.5, formality: 0.85 },
    legibility: 0.45, tags: ["luxury", "jewelry", "perfume"],
  },
  {
    family: "Cinzel", classification: "serif-oldstyle", era: "classical", roles: ["display"],
    weights: [400, 500, 600, 700, 800, 900], italics: [], variable: true,
    style: { geometric: 0.3, contrast: 0.45, width: 0.6, xHeight: 0.9, roundness: 0.2, warmth: 0.6, technicality: 0.05, expressiveness: 0.5, formality: 0.95 },
    legibility: 0.35, capsOnly: true, tags: ["roman", "classical", "stone", "monument"],
  },
  {
    family: "Marcellus", classification: "serif-transitional", era: "classical", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.35, contrast: 0.35, width: 0.55, xHeight: 0.6, roundness: 0.3, warmth: 0.65, technicality: 0.05, expressiveness: 0.45, formality: 0.9 },
    legibility: 0.5, tags: ["spa", "wellness", "stone", "interior"],
  },
  {
    family: "Noto Serif Display", classification: "serif-didone", era: "contemporary", roles: ["display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.35, contrast: 0.85, width: 0.5, xHeight: 0.55, roundness: 0.3, warmth: 0.5, technicality: 0.15, expressiveness: 0.4, formality: 0.9 },
    legibility: 0.45, tags: ["editorial", "museum", "gallery"],
  },
  {
    family: "Instrument Serif", classification: "serif-transitional", era: "contemporary", roles: ["display"],
    weights: [400], italics: [400], variable: false,
    style: { geometric: 0.3, contrast: 0.6, width: 0.38, xHeight: 0.55, roundness: 0.35, warmth: 0.6, technicality: 0.15, expressiveness: 0.55, formality: 0.7 },
    legibility: 0.45, superfamily: "instrument", tags: ["editorial", "studio", "portfolio"],
  },
  {
    family: "Rozha One", classification: "serif-didone", era: "contemporary", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.35, contrast: 0.95, width: 0.6, xHeight: 0.65, roundness: 0.35, warmth: 0.6, technicality: 0.05, expressiveness: 0.75, formality: 0.6 },
    legibility: 0.3, tags: ["poster", "bold", "headline"],
  },
  {
    family: "Roboto Slab", classification: "slab", era: "contemporary", roles: ["body", "display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [], variable: true,
    style: { geometric: 0.6, contrast: 0.1, width: 0.52, xHeight: 0.66, roundness: 0.2, warmth: 0.4, technicality: 0.55, expressiveness: 0.25, formality: 0.55 },
    legibility: 0.88,
  },
  {
    family: "Zilla Slab", classification: "slab", era: "contemporary", roles: ["display", "body"],
    weights: [300, 400, 500, 600, 700], italics: [300, 400, 500, 600, 700], variable: false,
    style: { geometric: 0.45, contrast: 0.25, width: 0.5, xHeight: 0.6, roundness: 0.2, warmth: 0.55, technicality: 0.45, expressiveness: 0.45, formality: 0.5 },
    legibility: 0.85, tags: ["mozilla", "web"],
  },
  {
    family: "Arvo", classification: "slab", era: "contemporary", roles: ["display", "body"],
    weights: [400, 700], italics: [400, 700], variable: false,
    style: { geometric: 0.75, contrast: 0.1, width: 0.55, xHeight: 0.6, roundness: 0.25, warmth: 0.55, technicality: 0.45, expressiveness: 0.4, formality: 0.45 },
    legibility: 0.8,
  },
  {
    family: "Bitter", classification: "slab", era: "contemporary", roles: ["body", "display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.45, contrast: 0.2, width: 0.52, xHeight: 0.66, roundness: 0.25, warmth: 0.6, technicality: 0.35, expressiveness: 0.3, formality: 0.55 },
    legibility: 0.9,
  },
  {
    family: "Josefin Slab", classification: "slab", era: "deco", roles: ["display"],
    weights: [100, 200, 300, 400, 500, 600, 700], italics: [100, 200, 300, 400, 500, 600, 700], variable: true,
    style: { geometric: 0.85, contrast: 0.1, width: 0.5, xHeight: 0.4, roundness: 0.25, warmth: 0.6, technicality: 0.3, expressiveness: 0.5, formality: 0.6 },
    legibility: 0.55, superfamily: "josefin", tags: ["typewriter", "vintage"],
  },
  {
    family: "Aleo", classification: "slab", era: "contemporary", roles: ["body", "display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.4, contrast: 0.2, width: 0.5, xHeight: 0.62, roundness: 0.55, warmth: 0.75, technicality: 0.2, expressiveness: 0.35, formality: 0.5 },
    legibility: 0.86,
  },
  {
    family: "Rokkitt", classification: "slab", era: "victorian", roles: ["display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.7, contrast: 0.15, width: 0.42, xHeight: 0.55, roundness: 0.2, warmth: 0.6, technicality: 0.35, expressiveness: 0.5, formality: 0.45 },
    legibility: 0.7,
  },
  {
    family: "Hepta Slab", classification: "slab", era: "contemporary", roles: ["display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [], variable: true,
    style: { geometric: 0.6, contrast: 0.1, width: 0.6, xHeight: 0.66, roundness: 0.15, warmth: 0.5, technicality: 0.55, expressiveness: 0.55, formality: 0.45 },
    legibility: 0.6,
  },
  {
    family: "Encode Sans Expanded", classification: "wide-extended", era: "contemporary", roles: ["display", "body"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [], variable: false,
    style: { geometric: 0.6, contrast: 0.04, width: 0.78, xHeight: 0.68, roundness: 0.2, warmth: 0.4, technicality: 0.6, expressiveness: 0.45, formality: 0.5 },
    legibility: 0.75,
  },
  {
    family: "Oswald", classification: "condensed", era: "contemporary", roles: ["display"],
    weights: [200, 300, 400, 500, 600, 700], italics: [], variable: true,
    style: { geometric: 0.55, contrast: 0.08, width: 0.25, xHeight: 0.7, roundness: 0.15, warmth: 0.45, technicality: 0.55, expressiveness: 0.5, formality: 0.5 },
    legibility: 0.55, ubiquitous: true, tags: ["headline", "news"],
  },
  {
    family: "Barlow Condensed", classification: "condensed", era: "contemporary", roles: ["display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: false,
    style: { geometric: 0.6, contrast: 0.04, width: 0.25, xHeight: 0.66, roundness: 0.4, warmth: 0.45, technicality: 0.6, expressiveness: 0.45, formality: 0.45 },
    legibility: 0.6, superfamily: "barlow", tags: ["signage", "sport"],
  },
  {
    family: "Antonio", classification: "condensed", era: "contemporary", roles: ["display"],
    weights: [100, 200, 300, 400, 500, 600, 700], italics: [], variable: true,
    style: { geometric: 0.55, contrast: 0.06, width: 0.2, xHeight: 0.75, roundness: 0.2, warmth: 0.4, technicality: 0.6, expressiveness: 0.55, formality: 0.5 },
    legibility: 0.45,
  },
  {
    family: "League Gothic", classification: "condensed", era: "victorian", roles: ["display"],
    weights: [400], italics: [], variable: true,
    style: { geometric: 0.5, contrast: 0.08, width: 0.15, xHeight: 0.78, roundness: 0.1, warmth: 0.5, technicality: 0.45, expressiveness: 0.6, formality: 0.45 },
    legibility: 0.35, tags: ["poster", "vintage", "gothic"],
  },
  {
    family: "Six Caps", classification: "condensed", era: "contemporary", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.6, contrast: 0.05, width: 0.02, xHeight: 0.9, roundness: 0.1, warmth: 0.4, technicality: 0.5, expressiveness: 0.85, formality: 0.35 },
    legibility: 0.2, tags: ["poster", "fashion"],
  },
  {
    family: "Sofia Sans Condensed", classification: "condensed", era: "contemporary", roles: ["display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.5, contrast: 0.06, width: 0.25, xHeight: 0.7, roundness: 0.3, warmth: 0.5, technicality: 0.5, expressiveness: 0.45, formality: 0.5 },
    legibility: 0.65, superfamily: "sofia",
  },
  {
    family: "Alumni Sans", classification: "condensed", era: "deco", roles: ["display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.55, contrast: 0.06, width: 0.2, xHeight: 0.7, roundness: 0.3, warmth: 0.45, technicality: 0.45, expressiveness: 0.6, formality: 0.6 },
    legibility: 0.4,
  },
  {
    family: "JetBrains Mono", classification: "monospace", era: "contemporary", roles: ["mono"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800], italics: [100, 200, 300, 400, 500, 600, 700, 800], variable: true,
    style: { geometric: 0.6, contrast: 0.03, width: 0.5, xHeight: 0.75, roundness: 0.2, warmth: 0.3, technicality: 0.95, expressiveness: 0.3, formality: 0.5 },
    legibility: 0.9, ubiquitous: true, tags: ["code"],
  },
  {
    family: "IBM Plex Mono", classification: "monospace", era: "contemporary", roles: ["mono"],
    weights: [100, 200, 300, 400, 500, 600, 700], italics: [100, 200, 300, 400, 500, 600, 700], variable: false,
    style: { geometric: 0.45, contrast: 0.08, width: 0.5, xHeight: 0.66, roundness: 0.2, warmth: 0.45, technicality: 0.8, expressiveness: 0.4, formality: 0.65 },
    legibility: 0.88, superfamily: "plex",
  },
  {
    family: "Space Mono", classification: "monospace", era: "80s", roles: ["mono", "display"],
    weights: [400, 700], italics: [400, 700], variable: false,
    style: { geometric: 0.75, contrast: 0.05, width: 0.55, xHeight: 0.66, roundness: 0.35, warmth: 0.45, technicality: 0.7, expressiveness: 0.7, formality: 0.35 },
    legibility: 0.7, tags: ["retro", "tech"],
  },
  {
    family: "DM Mono", classification: "monospace", era: "contemporary", roles: ["mono"],
    weights: [300, 400, 500], italics: [300, 400, 500], variable: false,
    style: { geometric: 0.75, contrast: 0.03, width: 0.5, xHeight: 0.66, roundness: 0.4, warmth: 0.5, technicality: 0.6, expressiveness: 0.4, formality: 0.45 },
    legibility: 0.82, superfamily: "dm",
  },
  {
    family: "Fira Code", classification: "monospace", era: "contemporary", roles: ["mono"],
    weights: [300, 400, 500, 600, 700], italics: [], variable: true,
    style: { geometric: 0.35, contrast: 0.05, width: 0.5, xHeight: 0.7, roundness: 0.3, warmth: 0.45, technicality: 0.95, expressiveness: 0.3, formality: 0.4 },
    legibility: 0.9, superfamily: "fira", tags: ["code"],
  },
  {
    family: "Roboto Mono", classification: "monospace", era: "contemporary", roles: ["mono"],
    weights: [100, 200, 300, 400, 500, 600, 700], italics: [100, 200, 300, 400, 500, 600, 700], variable: true,
    style: { geometric: 0.6, contrast: 0.03, width: 0.5, xHeight: 0.68, roundness: 0.25, warmth: 0.35, technicality: 0.85, expressiveness: 0.15, formality: 0.55 },
    legibility: 0.88, ubiquitous: true,
  },
  {
    family: "Source Code Pro", classification: "monospace", era: "contemporary", roles: ["mono"],
    weights: [200, 300, 400, 500, 600, 700, 800, 900], italics: [200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.4, contrast: 0.05, width: 0.5, xHeight: 0.62, roundness: 0.25, warmth: 0.45, technicality: 0.85, expressiveness: 0.2, formality: 0.55 },
    legibility: 0.9,
  },
  {
    family: "Martian Mono", classification: "monospace", era: "y2k", roles: ["mono", "display"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800], italics: [], variable: true,
    style: { geometric: 0.8, contrast: 0.02, width: 0.7, xHeight: 0.75, roundness: 0.2, warmth: 0.3, technicality: 0.95, expressiveness: 0.6, formality: 0.4 },
    legibility: 0.75, tags: ["space", "future"],
  },
  {
    family: "Red Hat Mono", classification: "monospace", era: "contemporary", roles: ["mono"],
    weights: [300, 400, 500, 600, 700], italics: [300, 400, 500, 600, 700], variable: true,
    style: { geometric: 0.65, contrast: 0.05, width: 0.5, xHeight: 0.66, roundness: 0.35, warmth: 0.5, technicality: 0.7, expressiveness: 0.35, formality: 0.5 },
    legibility: 0.85, superfamily: "redhat",
  },
  {
    family: "Geist Mono", classification: "monospace", era: "contemporary", roles: ["mono"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.7, contrast: 0.03, width: 0.5, xHeight: 0.7, roundness: 0.2, warmth: 0.25, technicality: 0.9, expressiveness: 0.3, formality: 0.55 },
    legibility: 0.88, superfamily: "geist",
  },
  {
    family: "Azeret Mono", classification: "monospace", era: "contemporary", roles: ["mono"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.65, contrast: 0.03, width: 0.55, xHeight: 0.7, roundness: 0.3, warmth: 0.4, technicality: 0.85, expressiveness: 0.45, formality: 0.45 },
    legibility: 0.82,
  },
  {
    family: "Spline Sans Mono", classification: "monospace", era: "contemporary", roles: ["mono"],
    weights: [300, 400, 500, 600, 700], italics: [300, 400, 500, 600, 700], variable: true,
    style: { geometric: 0.6, contrast: 0.05, width: 0.5, xHeight: 0.7, roundness: 0.4, warmth: 0.5, technicality: 0.7, expressiveness: 0.5, formality: 0.4 },
    legibility: 0.82, superfamily: "spline",
  },
  {
    family: "Sometype Mono", classification: "monospace", era: "contemporary", roles: ["mono"],
    weights: [400, 500, 600, 700], italics: [400, 500, 600, 700], variable: true,
    style: { geometric: 0.5, contrast: 0.05, width: 0.5, xHeight: 0.62, roundness: 0.3, warmth: 0.6, technicality: 0.55, expressiveness: 0.45, formality: 0.5 },
    legibility: 0.8,
  },
  {
    family: "Victor Mono", classification: "monospace", era: "contemporary", roles: ["mono"],
    weights: [100, 200, 300, 400, 500, 600, 700], italics: [100, 200, 300, 400, 500, 600, 700], variable: true,
    style: { geometric: 0.5, contrast: 0.05, width: 0.45, xHeight: 0.66, roundness: 0.3, warmth: 0.5, technicality: 0.8, expressiveness: 0.55, formality: 0.4 },
    legibility: 0.8,
  },
  {
    family: "Fragment Mono", classification: "monospace", era: "swiss", roles: ["mono"],
    weights: [400], italics: [400], variable: false,
    style: { geometric: 0.55, contrast: 0.04, width: 0.5, xHeight: 0.68, roundness: 0.2, warmth: 0.35, technicality: 0.75, expressiveness: 0.25, formality: 0.65 },
    legibility: 0.85, tags: ["swiss", "helvetica"],
  },
  {
    family: "Xanh Mono", classification: "monospace", era: "classical", roles: ["mono", "display"],
    weights: [400], italics: [400], variable: false,
    style: { geometric: 0.25, contrast: 0.35, width: 0.5, xHeight: 0.55, roundness: 0.3, warmth: 0.75, technicality: 0.35, expressiveness: 0.7, formality: 0.6 },
    legibility: 0.7, tags: ["editorial", "literary"],
  },
  {
    family: "Courier Prime", classification: "monospace", era: "swiss", roles: ["mono"],
    weights: [400, 700], italics: [400, 700], variable: false,
    style: { geometric: 0.45, contrast: 0.1, width: 0.5, xHeight: 0.6, roundness: 0.3, warmth: 0.75, technicality: 0.45, expressiveness: 0.45, formality: 0.55 },
    legibility: 0.82, tags: ["typewriter", "screenplay", "script"],
  },
  {
    family: "Overpass Mono", classification: "monospace", era: "contemporary", roles: ["mono"],
    weights: [300, 400, 500, 600, 700], italics: [], variable: true,
    style: { geometric: 0.55, contrast: 0.03, width: 0.5, xHeight: 0.66, roundness: 0.45, warmth: 0.45, technicality: 0.75, expressiveness: 0.3, formality: 0.5 },
    legibility: 0.85,
  },
  {
    family: "Chivo Mono", classification: "monospace", era: "contemporary", roles: ["mono"],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], italics: [100, 200, 300, 400, 500, 600, 700, 800, 900], variable: true,
    style: { geometric: 0.55, contrast: 0.04, width: 0.5, xHeight: 0.68, roundness: 0.2, warmth: 0.45, technicality: 0.7, expressiveness: 0.45, formality: 0.5 },
    legibility: 0.82, superfamily: "chivo",
  },
  {
    family: "Kode Mono", classification: "monospace", era: "y2k", roles: ["mono", "display"],
    weights: [400, 500, 600, 700], italics: [], variable: true,
    style: { geometric: 0.8, contrast: 0.03, width: 0.55, xHeight: 0.72, roundness: 0.4, warmth: 0.3, technicality: 0.95, expressiveness: 0.6, formality: 0.3 },
    legibility: 0.75, tags: ["cyber", "game"],
  },
  {
    family: "Reddit Mono", classification: "monospace", era: "contemporary", roles: ["mono"],
    weights: [200, 300, 400, 500, 600, 700, 800, 900], italics: [], variable: true,
    style: { geometric: 0.6, contrast: 0.04, width: 0.5, xHeight: 0.72, roundness: 0.35, warmth: 0.45, technicality: 0.75, expressiveness: 0.3, formality: 0.45 },
    legibility: 0.85, superfamily: "reddit",
  },
  {
    family: "Share Tech Mono", classification: "monospace", era: "80s", roles: ["mono"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.65, contrast: 0.02, width: 0.45, xHeight: 0.7, roundness: 0.1, warmth: 0.3, technicality: 0.95, expressiveness: 0.5, formality: 0.35 },
    legibility: 0.75, superfamily: "sharetech", tags: ["terminal", "hud"],
  },
  {
    family: "VT323", classification: "monospace", era: "80s", roles: ["mono", "display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.8, contrast: 0, width: 0.45, xHeight: 0.7, roundness: 0, warmth: 0.4, technicality: 1, expressiveness: 0.8, formality: 0.1 },
    legibility: 0.55, tags: ["terminal", "crt", "retro", "8bit"],
  },
  {
    family: "Major Mono Display", classification: "display-expressive", era: "y2k", roles: ["display"],
    weights: [400], italics: [], variable: false,
    style: { geometric: 0.9, contrast: 0.05, width: 0.65, xHeight: 1, roundness: 0.2, warmth: 0.3, technicality: 0.8, expressiveness: 0.9, formality: 0.3 },
    legibility: 0.3, tags: ["y2k", "future", "tech"],
  },
];
