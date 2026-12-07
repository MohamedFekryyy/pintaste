import assert from "node:assert/strict";
import test from "node:test";
import { buildFormProfile } from "../dist/taste/profile.js";
import { synthesizeDesignSystem, contrastRatio } from "../dist/taste/synthesizer.js";
import { copyBankFor, pickControlSet, rankPrimitives, SCENES } from "../dist/taste/primitives.js";
import { hexToOklch } from "../dist/taste/color.js";

const baseSignals = {
  contrastSpread: 0.45,
  shadowRatio: 0.3,
  highlightRatio: 0.2,
  edgeDensity: 0.25,
  negativeSpaceRatio: 0.6,
  gridLinearity: 0.5,
  textureEnergy: 0.1,
  densityClass: "balanced",
  geometryClass: "balanced",
};

function materials(overrides) {
  return {
    sampleCount: 12,
    glossiness: 0.05,
    specularShare: 0,
    gradientShare: 0.05,
    flatShare: 0.3,
    textureShare: 0.1,
    iridescence: 0,
    glassiness: 0,
    softFocus: 0.2,
    depth: 0.05,
    shadow: 0,
    glow: 0,
    roundness: 0,
    cornerRadiusRatio: null,
    superellipseN: null,
    shapeClass: "none",
    shapeVotes: {},
    grainNoise: 0,
    lineArt: 0,
    vividShare: 0.1,
    neutralShare: 0.8,
    meanChroma: 0.03,
    hueCount: 2,
    groundLightness: 0.9,
    isolatedSubjectShare: 0,
    centeredSubject: 0.2,
    symmetry: 0.3,
    mediumClass: "photo",
    mediumVotes: { photo: 10 },
    finishClass: "matte",
    finishVotes: { matte: 10 },
    ...overrides,
  };
}

const swatch = (hex, share, roleHint) => ({ hex, oklch: hexToOklch(hex), share, roleHint });

const BOARDS = {
  icons: {
    name: "Glossy icons",
    polarity: "mixed",
    avgLuminance: 0.48,
    avgChroma: 0.04,
    warmth: "cool",
    palette: [swatch("#0b0d12", 40, "ground"), swatch("#2a2c34", 12, "surface"), swatch("#f4f6f9", 28, "ink"), swatch("#47b5f6", 8, "accent"), swatch("#e36b46", 6, "accent"), swatch("#a85bb6", 6, "accent")],
    accents: [
      { hex: "#47b5f6", oklch: hexToOklch("#47b5f6"), pinCoverage: 0.44, share: 0.03, hueFamily: "azure" },
      { hex: "#e36b46", oklch: hexToOklch("#e36b46"), pinCoverage: 0.38, share: 0.02, hueFamily: "red" },
      { hex: "#a85bb6", oklch: hexToOklch("#a85bb6"), pinCoverage: 0.25, share: 0.02, hueFamily: "magenta" },
    ],
    pinLuminance: [0.12, 0.15, 0.1, 0.92, 0.95, 0.13, 0.9, 0.11],
    materials: materials({ glossiness: 0.42, gradientShare: 0.3, depth: 0.5, glow: 0.3, cornerRadiusRatio: 0.24, shapeClass: "squircle", isolatedSubjectShare: 0.9, mediumClass: "3d-render", mediumVotes: { "3d-render": 11, illustration: 3 }, finishClass: "glossy", finishVotes: { glossy: 9, matte: 5 } }),
    hueDiversity: 0.6,
  },
  interior: {
    name: "Interior",
    polarity: "light",
    avgLuminance: 0.7,
    avgChroma: 0.02,
    warmth: "neutral",
    palette: [swatch("#b0aca8", 50, "ground"), swatch("#cfcbc8", 25, "surface"), swatch("#141d18", 15, "ink"), swatch("#928c87", 10, "muted")],
    accents: [],
    pinLuminance: [0.72, 0.65, 0.7, 0.6, 0.74, 0.68],
    materials: materials({ gradientShare: 0.08, mediumVotes: { photo: 6 } }),
    hueDiversity: 0.2,
    signals: { ...baseSignals, gridLinearity: 0.62, geometryClass: "architectural" },
  },
  print: {
    name: "Grain studies",
    polarity: "light",
    avgLuminance: 0.75,
    avgChroma: 0.07,
    warmth: "warm",
    palette: [swatch("#ece7e0", 50, "ground"), swatch("#dcd1c5", 20, "surface"), swatch("#1f221c", 15, "ink"), swatch("#ff6a2b", 8, "accent"), swatch("#2f6fd6", 7, "accent")],
    accents: [
      { hex: "#ff6a2b", oklch: hexToOklch("#ff6a2b"), pinCoverage: 0.5, share: 0.04, hueFamily: "orange" },
      { hex: "#2f6fd6", oklch: hexToOklch("#2f6fd6"), pinCoverage: 0.3, share: 0.03, hueFamily: "blue" },
    ],
    pinLuminance: [0.8, 0.75, 0.7, 0.82, 0.78],
    materials: materials({ grainNoise: 0.6, gradientShare: 0.35, mediumClass: "typography", mediumVotes: { typography: 4, illustration: 2 }, finishClass: "grainy", finishVotes: { grainy: 5, matte: 1 }, shapeClass: "rounded", cornerRadiusRatio: 0.06 }),
    hueDiversity: 0.4,
  },
};

function synth(key) {
  const b = BOARDS[key];
  const signals = b.signals ?? baseSignals;
  const form = buildFormProfile({ signals, materials: b.materials, palette: { hueDiversity: b.hueDiversity, gradients: [], accents: [] }, pinLuminance: b.pinLuminance, polarity: b.polarity, avgLuminance: b.avgLuminance, name: b.name });
  const ds = synthesizeDesignSystem(
    { slug: key, name: b.name, polarity: b.polarity, avgLuminance: b.avgLuminance, avgChroma: b.avgChroma, warmth: b.warmth, aspectProfile: { portrait: 1, square: 1, landscape: 1 }, palette: b.palette, accents: b.accents, hueDiversity: b.hueDiversity, form, pins: [], sampledCount: b.pinLuminance.length },
    signals,
  );
  return { form, ds };
}

test("Form profile reads medium, corners, finish and bimodal polarity from measured signals", () => {
  const icons = synth("icons").form;
  assert.equal(icons.medium, "render");
  assert.equal(icons.cornerModel, "squircle");
  assert.equal(icons.materialModel, "glossy");
  assert.equal(icons.bimodal, true);
  assert.equal(icons.primaryMode, "dark");
  assert.ok(icons.evidence.length >= 4);

  const interior = synth("interior").form;
  assert.equal(interior.medium, "photo");
  assert.equal(interior.cornerModel, "sharp");
  assert.equal(interior.materialModel, "matte");
  assert.equal(interior.bimodal, false);

  const print = synth("print").form;
  assert.equal(print.medium, "print");
  assert.equal(print.materialModel, "grain");
  assert.equal(print.motion, "drift");
});

test("Soft glows on a mostly matte board do not make the whole board glossy", () => {
  const form = buildFormProfile({
    signals: baseSignals,
    materials: materials({ glossiness: 0.31, isolatedSubjectShare: 0.5, finishClass: "glossy", finishVotes: { matte: 14, glossy: 9 } }),
    polarity: "light",
    avgLuminance: 0.7,
  });
  assert.equal(form.materialModel, "mixed");
});

test("Distinct boards produce distinct fonts, primitives, control sets and scenes", () => {
  const results = Object.keys(BOARDS).map((k) => ({ key: k, ...synth(k) }));
  const displays = new Set(results.map((r) => r.ds.fonts.display.family));
  assert.equal(displays.size, 3, `expected 3 display faces, got ${[...displays].join(", ")}`);
  const controls = new Set(results.map((r) => pickControlSet(r.form).id));
  assert.equal(controls.size, 3);
  const scenes = new Set(results.map((r) => SCENES[r.form.medium].id));
  assert.equal(scenes.size, 3);
  const heroes = results.map((r) => {
    const ctx = { name: r.key, slug: r.key, form: r.form, accents: ["#47b5f6", "#e36b46"], copy: copyBankFor(r.form, 8, r.key) };
    return rankPrimitives(ctx)[0].primitive.id;
  });
  assert.equal(new Set(heroes).size, 3, `hero primitives: ${heroes.join(", ")}`);
});

test("Bimodal boards commit to one ground with an alternate instead of averaging to grey", () => {
  const { ds } = synth("icons");
  const ground = hexToOklch(ds.tokens["--taste-ground"]);
  assert.ok(ground.l < 0.3, `ground ${ds.tokens["--taste-ground"]} should stay dark`);
  assert.ok(ds.tokens["--taste-ground-alt"]);
  assert.ok(hexToOklch(ds.tokens["--taste-ground-alt"]).l > 0.85);
  assert.ok(contrastRatio(ds.tokens["--taste-ink"], ds.tokens["--taste-ground"]) >= 7);
});

test("Measured accents keep their chroma; contrast fixes only touch the text variant", () => {
  const { ds } = synth("icons");
  assert.equal(ds.tokens["--taste-accent"], "#47b5f6");
  assert.equal(ds.tokens["--taste-accent-2"], "#e36b46");
  assert.ok(contrastRatio(ds.tokens["--taste-accent-text"], ds.tokens["--taste-ground"]) >= 4.5);
  const { ds: print } = synth("print");
  assert.equal(print.tokens["--taste-accent"], "#ff6a2b");
  const text = hexToOklch(print.tokens["--taste-accent-text"]);
  assert.ok(Math.abs(text.h - hexToOklch("#ff6a2b").h) < 12, "accent text keeps the accent hue");
});

test("Material tokens appear only when the board measures them", () => {
  const icons = synth("icons").ds.tokens;
  assert.ok(icons["--taste-highlight"]);
  assert.ok(icons["--taste-rim"]);
  assert.equal(icons["--taste-grain"], undefined);
  const print = synth("print").ds.tokens;
  assert.ok(print["--taste-grain"]);
  assert.ok(!print["--taste-grain"].includes("http://"), "data URI is percent-encoded");
  assert.equal(print["--taste-highlight"], undefined);
  const interior = synth("interior").ds.tokens;
  assert.equal(interior["--taste-radius-panel"], "0px");
  assert.equal(interior["--taste-stroke"], "2px");
  assert.equal(interior["--taste-shadow"], "none");
});

test("Rules stay single-line, carry a number, and describe primitives rather than diagnostics", () => {
  for (const key of Object.keys(BOARDS)) {
    const { ds } = synth(key);
    for (const rule of ds.rules) {
      assert.ok(rule.length <= 130, `rule too long (${rule.length}): ${rule}`);
      assert.match(rule, /\d/, `rule without a number: ${rule}`);
      assert.doesNotMatch(rule, /--taste-/, "rules avoid token names (comments mangle --)");
    }
    assert.doesNotMatch(ds.feels, /orthogonal edge alignment|calm negative space/);
    assert.ok(ds.typography?.rationale);
  }
});
