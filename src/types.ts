export interface NormalizedPin {
  id: string;
  title: string;
  description: string;
  url: string;
  imageUrl: string;
  thumbUrl: string;
  width?: number;
  height?: number;
  dominantColor?: string;
  link?: string;
  domain?: string;
  pubDate?: string;
  boardSlug?: string;
}

export interface PublicBoardSummary {
  id?: string;
  name: string;
  slug: string;
  url: string;
  description: string;
  pinCount: number;
  privacy: string;
  coverUrl?: string;
}

export interface NormalizedCollection {
  slug: string;
  kind: "board" | "section" | "profile";
  source: "public" | "v5";
  sourceUrl: string;
  username?: string;
  boardSlug?: string;
  sectionSlug?: string;
  boardId?: string;
  name: string;
  description: string;
  pinCount: number;
  fetchedAt: string;
  pins: NormalizedPin[];
  childBoards?: PublicBoardSummary[];
}

export interface OklchColor {
  l: number;
  c: number;
  h: number;
}

export interface PaletteSwatch {
  hex: string;
  oklch: OklchColor;
  share: number;
  roleHint: "ground" | "surface" | "ink" | "muted" | "accent";
}

export type RefreshMode = "auto" | "force" | "cache";

export interface LiveSyncStatus {
  mode: RefreshMode;
  checked: boolean;
  changed: boolean;
  stale: boolean;
  lastCheckedAt: string;
  newPinsCount: number;
  removedPinsCount: number;
  newPins: Array<{ id: string; title: string; url: string }>;
  paletteShifted?: boolean;
  canvasDriftNote?: string;
  error?: string;
}

export interface VisualSignals {
  contrastSpread: number;
  shadowRatio: number;
  highlightRatio: number;
  edgeDensity: number;
  negativeSpaceRatio: number;
  gridLinearity: number;
  textureEnergy: number;
  densityClass: "minimal" | "balanced" | "dense";
  geometryClass: "architectural" | "balanced" | "organic";
}

export type TasteMedium = "render" | "photo" | "illustration" | "ui" | "print" | "mixed";
export type CornerModel = "sharp" | "soft" | "round" | "squircle" | "pill";
export type MaterialModel = "matte" | "glossy" | "glass" | "grain" | "mixed";
export type DepthModel = "flat" | "contact" | "soft" | "layered";
export type MotionPersonality = "spring" | "daylight" | "drift" | "crisp";

/**
 * Board-level form reading derived from measured material, shape, palette and
 * medium signals. Drives tokens, primitive selection and canvas composition.
 */
export interface FormProfile {
  medium: TasteMedium;
  mediumWeights: Record<TasteMedium, number>;
  cornerModel: CornerModel;
  cornerRadiusRatio: number;
  materialModel: MaterialModel;
  depthModel: DepthModel;
  motion: MotionPersonality;
  gloss: number;
  glow: number;
  glass: number;
  gradient: number;
  grain: number;
  depth: number;
  flatness: number;
  hueDiversity: number;
  isolation: number;
  bimodal: boolean;
  primaryMode: "light" | "dark";
  /** Short human-readable evidence lines explaining each reading. */
  evidence: string[];
}

export interface AccentColor {
  hex: string;
  oklch: OklchColor;
  /** Fraction of sampled pins in which this hue family appears (0..1). */
  pinCoverage: number;
  share: number;
  hueFamily: string;
}

export interface DigestGradient {
  /** Hex stops in order along the observed ramp. */
  stops: string[];
  kind: "hue-sweep" | "tonal";
  /** Number of pins showing a similar ramp. */
  recurrence: number;
}

export interface FontRoleSpec {
  family: string;
  weights: number[];
  role: string;
}

export interface TypeScaleStep {
  role: string;
  family: "display" | "body" | "mono";
  weight: number;
  sizePx: number;
  lineHeightPx: number;
  tracking: string;
  sample: string;
}

export interface SynthesizedDesignSystem {
  archetype: string;
  feels: string;
  rules: string[];
  avoid: string[];
  swaps: string;
  tokens: Record<string, string>;
  googleFontsUrl: string;
  fonts: {
    display: FontRoleSpec;
    body: FontRoleSpec;
    mono: FontRoleSpec;
  };
  typeScale: TypeScaleStep[];
  /** Board-level form reading the system was built from (absent on legacy digests). */
  form?: FormProfile;
  /** Why each typeface was chosen, plus runner-up families per role. */
  typography?: {
    rationale: string;
    drivers: string[];
    alternates: Record<"display" | "body" | "mono", string[]>;
  };
  geometry: {
    controlRadiusPx: number;
    panelRadiusPx: number;
    borderWidthPx: number;
    spacingUnitPx: number;
    motionDurationMs: number;
    easing: string;
  };
}

export interface VisualDigest {
  slug: string;
  name: string;
  sourceUrl: string;
  kind: "board" | "section" | "profile";
  pinCount: number;
  sampledCount: number;
  sampleLimit?: number;
  fetchedAt: string;
  lastCheckedAt?: string;
  pinSignature?: string;
  polarity: "light" | "dark" | "mixed";
  avgLuminance: number;
  avgChroma: number;
  warmth: "warm" | "cool" | "neutral";
  aspectProfile: {
    portrait: number;
    square: number;
    landscape: number;
  };
  palette: PaletteSwatch[];
  signals?: VisualSignals;
  form?: FormProfile;
  accents?: AccentColor[];
  gradients?: DigestGradient[];
  /** Measured colour relationship between accents (e.g. iridescent, analogous, neutral-with-pop). */
  harmony?: string;
  hueDiversity?: number;
  designSystem?: SynthesizedDesignSystem;
  topDomains: Array<{ domain: string; count: number }>;
  pins: NormalizedPin[];
  childBoards?: PublicBoardSummary[];
}

export interface ProjectCollectionBinding {
  slug: string;
  sourceUrl: string;
  kind: "board" | "section" | "profile";
  tasteDir: string;
  syncedAt: string;
}

export interface ProjectBinding {
  version: 1;
  projectCollections: ProjectCollectionBinding[];
  profileSlug?: string;
}

export interface RegistryEntry {
  slug: string;
  name: string;
  kind: "board" | "section" | "profile";
  sourceUrl: string;
  tasteDir: string;
  syncedAt: string;
  lastCheckedAt?: string;
  pinSignature?: string;
  pinCount: number;
  sampledCount: number;
  polarity: "light" | "dark" | "mixed";
  status: "starter" | "refined";
  feels?: string;
}

export interface GlobalRegistry {
  version: 1;
  profileSlug?: string;
  collections: Record<string, RegistryEntry>;
}

export interface ParsedCanvasPiece {
  id: string;
  name: string;
  width?: number;
  height?: number;
}

export interface ParsedTasteCanvas {
  path: string;
  title: string;
  status: "starter" | "refined";
  source?: string;
  feels?: string;
  rules: string[];
  swaps?: string;
  avoid?: string;
  rootVars: Record<string, string>;
  pieces: ParsedCanvasPiece[];
}

export type FetchImpl = typeof fetch;
