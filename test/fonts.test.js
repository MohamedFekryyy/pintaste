import assert from "node:assert/strict";
import test from "node:test";
import {
  FONT_CATALOG,
  buildGoogleFontsUrl,
  deriveTypeVoice,
  selectTypography,
  typographyInputFromDigest,
} from "../dist/taste/fonts.js";

const VECTORS = {
  "y2k-chrome": {
    slug: "y2k-chrome", name: "glossy future", polarity: "dark", warmth: "cool", avgLuminance: 0.28, avgChroma: 0.15,
    contrastSpread: 0.7, edgeDensity: 0.3, negativeSpaceRatio: 0.45, gridLinearity: 0.42, textureEnergy: 0.08,
    roundness: 0.85, glossiness: 0.85, gradientShare: 0.7, depth: 0.75, hueDiversity: 0.8,
  },
  "ceramics-studio": {
    slug: "ceramics-studio", name: "studio pottery", polarity: "light", warmth: "warm", avgLuminance: 0.74, avgChroma: 0.05,
    contrastSpread: 0.38, edgeDensity: 0.2, negativeSpaceRatio: 0.58, gridLinearity: 0.33, textureEnergy: 0.55,
    roundness: 0.6, glossiness: 0.1, gradientShare: 0.1, depth: 0.2, hueDiversity: 0.2,
  },
  "swiss-grid": {
    slug: "swiss-grid", name: "grid systems", polarity: "light", warmth: "neutral", avgLuminance: 0.82, avgChroma: 0.03,
    contrastSpread: 0.72, edgeDensity: 0.22, negativeSpaceRatio: 0.7, gridLinearity: 0.74, textureEnergy: 0.05,
  },
  "dev-dashboard": {
    slug: "dev-dashboard", name: "product ui", polarity: "dark", warmth: "cool", avgLuminance: 0.2, avgChroma: 0.04,
    contrastSpread: 0.55, edgeDensity: 0.38, negativeSpaceRatio: 0.5, gridLinearity: 0.7, textureEnergy: 0.06,
    roundness: 0.25, glossiness: 0.15,
  },
  "luxury-fashion": {
    slug: "luxury-fashion", name: "atelier", polarity: "light", warmth: "neutral", avgLuminance: 0.8, avgChroma: 0.02,
    contrastSpread: 0.78, edgeDensity: 0.14, negativeSpaceRatio: 0.78, gridLinearity: 0.5, textureEnergy: 0.12,
    roundness: 0.2, glossiness: 0.3,
  },
  "seventies-groove": {
    slug: "seventies-groove", name: "sunset lounge", polarity: "mixed", warmth: "warm", avgLuminance: 0.52, avgChroma: 0.14,
    contrastSpread: 0.5, edgeDensity: 0.3, negativeSpaceRatio: 0.42, gridLinearity: 0.36, textureEnergy: 0.4,
    roundness: 0.8, glossiness: 0.2, gradientShare: 0.3, hueDiversity: 0.45,
  },
  "brutalist-poster": {
    slug: "brutalist-poster", name: "street posters", polarity: "mixed", warmth: "neutral", avgLuminance: 0.5, avgChroma: 0.1,
    contrastSpread: 0.85, edgeDensity: 0.55, negativeSpaceRatio: 0.28, gridLinearity: 0.62, textureEnergy: 0.35,
    roundness: 0.05, hueDiversity: 0.5,
  },
  "kids-candy": {
    slug: "kids-candy", name: "playroom", polarity: "light", warmth: "warm", avgLuminance: 0.75, avgChroma: 0.16,
    contrastSpread: 0.45, edgeDensity: 0.28, negativeSpaceRatio: 0.48, gridLinearity: 0.4, textureEnergy: 0.12,
    roundness: 0.95, glossiness: 0.35, gradientShare: 0.25, depth: 0.5, hueDiversity: 0.9,
  },
  "cyber-hud": {
    slug: "cyber-hud", name: "night city", polarity: "dark", warmth: "cool", avgLuminance: 0.15, avgChroma: 0.13,
    contrastSpread: 0.75, edgeDensity: 0.48, negativeSpaceRatio: 0.35, gridLinearity: 0.68, textureEnergy: 0.2,
    roundness: 0.05, glossiness: 0.5, gradientShare: 0.35, hueDiversity: 0.55,
  },
  "nordic-interior": {
    slug: "nordic-interior", name: "calm rooms", polarity: "light", warmth: "neutral", avgLuminance: 0.78, avgChroma: 0.025,
    contrastSpread: 0.4, edgeDensity: 0.16, negativeSpaceRatio: 0.68, gridLinearity: 0.6, textureEnergy: 0.22,
    roundness: 0.4, glossiness: 0.1,
  },
  "dark-academia": {
    slug: "dark-academia", name: "old library", polarity: "dark", warmth: "warm", avgLuminance: 0.3, avgChroma: 0.05,
    contrastSpread: 0.6, edgeDensity: 0.34, negativeSpaceRatio: 0.4, gridLinearity: 0.45, textureEnergy: 0.5,
    roundness: 0.3, glossiness: 0.2,
  },
  "botanical-print": {
    slug: "botanical-print", name: "pressed flowers", polarity: "light", warmth: "warm", avgLuminance: 0.7, avgChroma: 0.08,
    contrastSpread: 0.45, edgeDensity: 0.35, negativeSpaceRatio: 0.5, gridLinearity: 0.3, textureEnergy: 0.45,
  },
};

const CATALOG = new Map(FONT_CATALOG.map((entry) => [entry.family, entry]));
const CSS2_URL =
  /^https:\/\/fonts\.googleapis\.com\/css2\?(?:family=[A-Za-z0-9+]+(?::(?:wght@\d{3}(?:;\d{3})*|ital@(?:0;1|1)|ital,wght@[01],\d{3}(?:;[01],\d{3})*))?&)+display=swap$/;

function assertValidCss2(url) {
  assert.match(url, CSS2_URL, `not css2 syntax: ${url}`);
  const query = new URL(url).searchParams;
  assert.equal(query.get("display"), "swap");
  const families = query.getAll("family");
  const names = families.map((f) => f.split(":")[0]);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)), "families must be sorted");
  assert.equal(new Set(names).size, names.length, "families must not repeat");
  for (const spec of families) {
    const [name, axes] = spec.split(":");
    const entry = CATALOG.get(name);
    assert.ok(entry, `unknown family ${name}`);
    if (!axes) continue;
    const [tags, values] = axes.split("@");
    const tuples = values.split(";").map((t) => t.split(",").map(Number));
    const sorted = [...tuples].sort((a, b) => a[0] - b[0] || (a[1] ?? 0) - (b[1] ?? 0));
    assert.deepEqual(tuples, sorted, `axis tuples must be sorted in ${spec}`);
    if (tags === "wght") for (const [w] of tuples) assert.ok(entry.weights.includes(w), `${name} has no ${w}`);
    if (tags === "ital,wght") {
      for (const [ital, w] of tuples) {
        assert.ok((ital ? entry.italics : entry.weights).includes(w), `${name} has no ${ital ? "italic " : ""}${w}`);
      }
    }
  }
}

test("selectTypography is deterministic for the same input", () => {
  for (const vector of Object.values(VECTORS)) {
    const a = selectTypography(structuredClone(vector));
    const b = selectTypography(structuredClone(vector));
    assert.deepEqual(a, b);
  }
});

test("varied taste vectors produce at least 6 different display families", () => {
  const displays = new Set(Object.values(VECTORS).map((v) => selectTypography(v).display.family));
  assert.ok(displays.size >= 6, `only ${displays.size} display families: ${[...displays].join(", ")}`);
});

test("dark glossy rounded board and warm textured organic board get clearly different pairings", () => {
  const glossy = selectTypography(VECTORS["y2k-chrome"]);
  const organic = selectTypography(VECTORS["ceramics-studio"]);
  assert.notEqual(glossy.display.family, organic.display.family);
  assert.notEqual(glossy.body.family, organic.body.family);
  assert.notEqual(glossy.mono.family, organic.mono.family);
  assert.notEqual(glossy.display.classification, organic.display.classification);
  assert.ok(glossy.target.roundness > organic.target.roundness - 0.05);
  assert.ok(organic.target.warmth - glossy.target.warmth > 0.4);
  assert.ok(glossy.target.expressiveness - organic.target.expressiveness > 0.3);
  assert.ok(organic.target.geometric < glossy.target.geometric);
});

test("generated Google Fonts URLs are valid css2 syntax", () => {
  for (const vector of Object.values(VECTORS)) {
    const pick = selectTypography(vector);
    assertValidCss2(pick.googleFontsUrl);
    for (const role of ["display", "body", "mono"]) {
      assert.ok(pick.googleFontsUrl.includes(`family=${pick[role].family.replace(/ /g, "+")}`));
    }
  }
  assert.equal(
    buildGoogleFontsUrl([
      { family: "Space Mono", weights: [400] },
      { family: "Fraunces", weights: [600, 400], italicWeights: [400] },
      { family: "Instrument Serif", weights: [400], italicWeights: [400] },
      { family: "Fraunces", weights: [500] },
    ]),
    "https://fonts.googleapis.com/css2?family=Fraunces:ital,wght@0,400;0,500;0,600;1,400&family=Instrument+Serif:ital@0;1&family=Space+Mono&display=swap",
  );
});

test("pick exposes roles, alternates, rationale and drop-in font specs", () => {
  const pick = selectTypography(VECTORS["luxury-fashion"]);
  for (const role of ["display", "body", "mono"]) {
    const spec = pick[role];
    const entry = CATALOG.get(spec.family);
    assert.ok(entry.roles.includes(role), `${spec.family} cannot serve ${role}`);
    assert.ok(spec.weights.length > 0 && spec.weights.every((w) => entry.weights.includes(w)));
    assert.equal(typeof spec.role, "string");
    assert.equal(pick.alternates[role].length, 3);
    assert.ok(pick.alternates[role].every((alt) => alt.family !== spec.family));
  }
  assert.ok(CATALOG.get(pick.body.family).legibility >= 0.78);
  assert.ok(pick.rationale.includes(pick.display.family));
  assert.ok(pick.rationale.startsWith("Measured:"));
  assert.ok(pick.drivers.length > 0);
});

test("material signals are optional and slugs only break near-ties", () => {
  const { roundness, glossiness, gradientShare, depth, hueDiversity, ...bare } = VECTORS["y2k-chrome"];
  const pick = selectTypography(bare);
  assertValidCss2(pick.googleFontsUrl);
  const reslugged = selectTypography({ ...VECTORS["swiss-grid"], slug: "another-board" });
  const original = selectTypography(VECTORS["swiss-grid"]);
  assert.deepEqual(reslugged.target, original.target);
  assert.notEqual(selectTypography(VECTORS["kids-candy"]).display.classification, "serif-didone");
});

test("deriveTypeVoice varies the typographic voice with the taste vector", () => {
  const voices = Object.values(VECTORS).map((v) => deriveTypeVoice(v, selectTypography(v)));
  for (const voice of voices) {
    assert.ok(voice.scaleRatio >= 1.125 && voice.scaleRatio <= 1.5);
    assert.ok(voice.bodySizePx >= 14 && voice.bodySizePx <= 17);
    assert.ok(voice.bodyLineHeight >= 1.4 && voice.bodyLineHeight <= 1.75);
    assert.ok(voice.displayWeight >= 100 && voice.displayWeight <= 900);
    assert.match(voice.displayTracking, /^-?\d+(?:\.\d+)?em$/);
    assert.equal(voice.steps.length, 7);
  }
  assert.ok(new Set(voices.map((v) => v.scaleRatio)).size >= 3, "scale ratio should vary");
  assert.ok(new Set(voices.map((v) => v.labelCase)).size === 2, "label casing should vary");
  assert.ok(new Set(voices.map((v) => v.displayWeight)).size >= 3, "display weight should vary");
  const dense = deriveTypeVoice(VECTORS["brutalist-poster"]);
  const airy = deriveTypeVoice(VECTORS["luxury-fashion"]);
  assert.ok(airy.scaleRatio > dense.scaleRatio);
});

test("typographyInputFromDigest maps analyzer output", () => {
  const input = typographyInputFromDigest(
    {
      slug: "s", name: "Board", polarity: "light", warmth: "warm", avgLuminance: 0.7, avgChroma: 0.06,
      pins: [{ title: "Ceramic vase" }, { title: "" }],
    },
    {
      contrastSpread: 0.4, shadowRatio: 0.1, highlightRatio: 0.2, edgeDensity: 0.2, negativeSpaceRatio: 0.6,
      gridLinearity: 0.35, textureEnergy: 0.5, densityClass: "balanced", geometryClass: "organic",
    },
    { roundness: 0.7 },
  );
  assert.deepEqual(input.pinTitles, ["Ceramic vase"]);
  assert.equal(input.roundness, 0.7);
  const unmeasured = typographyInputFromDigest(
    {
      slug: "s", name: "Board", polarity: "dark", warmth: "cool", avgLuminance: 0.2, avgChroma: 0.1, pins: [],
      form: { gloss: 0.8, gradient: 0.6, depth: 0.5, hueDiversity: 0.7, cornerRadiusRatio: null },
    },
    {
      contrastSpread: 0.6, shadowRatio: 0.3, highlightRatio: 0.1, edgeDensity: 0.3, negativeSpaceRatio: 0.5,
      gridLinearity: 0.5, textureEnergy: 0.1, densityClass: "balanced", geometryClass: "balanced",
    },
    { roundness: 0, cornerRadiusRatio: null },
  );
  assert.equal(unmeasured.roundness, undefined, "roundness without measured shapes stays unknown");
  assert.equal(unmeasured.glossiness, 0.8);
  assert.equal(unmeasured.gradientShare, 0.6);
  assert.equal(input.geometryClass, "organic");
  assertValidCss2(selectTypography(input).googleFontsUrl);
});
