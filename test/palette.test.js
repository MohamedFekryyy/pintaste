import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { extractPalette } from "../dist/taste/palette.js";

function svgPin(body, { width = 200, height = 200, background = "#ffffff" } = {}) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="${background}"/>
    ${body}
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toBuffer();
}

const VIVID = ["#ff3b30", "#ffcc00", "#34c759", "#007aff", "#af52de"];

async function vividSubjectPins() {
  const pins = [];
  for (let i = 0; i < 10; i++) {
    const color = VIVID[i % VIVID.length];
    const cx = 80 + (i % 3) * 20;
    const cy = 90 + (i % 2) * 20;
    pins.push(await svgPin(`<circle cx="${cx}" cy="${cy}" r="52" fill="${color}"/>`));
  }
  return pins;
}

async function mutedBeigePins() {
  const tones = [
    ["#e9e1d4", "#cdbfa9", "#a99a85"],
    ["#efe8dc", "#d8cbb8", "#8f8576"],
    ["#e2d8c8", "#c9b79c", "#b3a690"],
    ["#f1ece4", "#d4c8b6", "#7d7468"],
    ["#e6ddcf", "#bfb19c", "#9c8f7d"],
    ["#ece5d9", "#d1c3ae", "#a39684"],
  ];
  const pins = [];
  for (const [bg, mid, dark] of tones) {
    pins.push(
      await svgPin(
        `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
           <stop offset="0" stop-color="${bg}"/><stop offset="1" stop-color="${mid}"/>
         </linearGradient></defs>
         <rect x="0" y="110" width="200" height="90" fill="url(#g)"/>
         <rect x="30" y="60" width="90" height="70" fill="${mid}"/>
         <rect x="130" y="40" width="40" height="120" fill="${dark}"/>
         <rect x="40" y="140" width="120" height="12" fill="${dark}"/>`,
        { background: bg },
      ),
    );
  }
  return pins;
}

async function gradientIconPins() {
  const ramps = [
    ["#ff2d95", "#7b2ff7", "#00c2ff"],
    ["#ff3d7f", "#8a3ffc", "#14b8ff"],
    ["#ff4fa3", "#6e3bff", "#00d0ff"],
    ["#ff2079", "#7f2cf5", "#1cc8ff"],
  ];
  const pins = [];
  for (const [i, [a, b, c]] of ramps.entries()) {
    const x2 = i % 2 === 0 ? "1" : "0";
    pins.push(
      await svgPin(
        `<defs><linearGradient id="g" x1="0" y1="0" x2="${x2}" y2="1">
           <stop offset="0" stop-color="${a}"/><stop offset="0.5" stop-color="${b}"/><stop offset="1" stop-color="${c}"/>
         </linearGradient></defs>
         <rect x="30" y="30" width="140" height="140" rx="34" fill="url(#g)"/>`,
        { background: "#0d0d12" },
      ),
    );
  }
  return pins;
}

test("vivid subjects on white grounds surface several accents and a light ground", async () => {
  const result = await extractPalette(await vividSubjectPins());
  assert.equal(result.sampledPins, 10);

  const ground = result.neutrals.find((n) => n.role === "ground");
  assert.ok(ground, "ground neutral present");
  assert.ok(ground.oklch.l > 0.9, `ground should be light, got ${ground.hex}`);

  assert.ok(result.accents.length >= 4, `expected >= 4 accents, got ${result.accents.length}`);
  const families = new Set(result.accents.map((a) => a.hueFamily));
  assert.ok(families.size >= 4, `expected distinct hue families, got ${[...families]}`);
  for (const a of result.accents) {
    assert.ok(a.oklch.c >= 0.085, `accent ${a.hex} should be chromatic`);
    assert.ok(a.pinCoverage > 0 && a.pinCoverage <= 1);
    assert.ok(a.subjectness > 0.5, `accent ${a.hex} sits on subjects`);
    assert.ok(a.share < 0.25, "accents are not ranked by raw area");
  }

  assert.ok(result.hueDiversity >= 0.25, `hueDiversity ${result.hueDiversity}`);
  assert.ok(!["neutral", "monochrome", "neutral-with-pop"].includes(result.harmony), result.harmony);
  assert.ok(result.chromaProfile.subjectP90 > result.chromaProfile.backgroundP90);

  // Backward-compatible legacy palette
  assert.ok(result.palette.length >= 3 && result.palette.length <= 8);
  assert.equal(result.palette[0].roleHint, "ground");
  assert.ok(result.palette.some((s) => s.roleHint === "ink"));
  assert.ok(result.palette.some((s) => s.roleHint === "accent"));
  for (const s of result.palette) {
    assert.match(s.hex, /^#[0-9a-f]{6}$/);
    assert.ok(Number.isInteger(s.share) && s.share >= 1 && s.share <= 100);
    assert.ok(typeof s.oklch.l === "number" && typeof s.oklch.c === "number" && typeof s.oklch.h === "number");
  }
});

test("muted beige boards stay restrained: at most one accent and low diversity", async () => {
  const result = await extractPalette(await mutedBeigePins());
  assert.ok(result.accents.length <= 1, `expected <= 1 accent, got ${result.accents.map((a) => a.hex)}`);
  assert.ok(result.hueDiversity < 0.1, `hueDiversity ${result.hueDiversity}`);
  assert.ok(["neutral", "neutral-with-pop", "monochrome"].includes(result.harmony), result.harmony);
  assert.notEqual(result.temperature, "cool");
  const ground = result.neutrals.find((n) => n.role === "ground");
  assert.ok(ground && ground.oklch.l > 0.8, "beige ground");
  assert.ok(result.palette.length >= 3);
});

test("linear-gradient icons are reported as observed gradient stops", async () => {
  const result = await extractPalette(await gradientIconPins());
  assert.ok(result.gradients.length >= 1, "gradient detected");
  const sweep = result.gradients.find((g) => g.kind === "hue-sweep");
  assert.ok(sweep, `expected a hue sweep, got ${JSON.stringify(result.gradients.map((g) => g.kind))}`);
  assert.ok(sweep.stops.length >= 2 && sweep.stops.length <= 3);
  assert.ok(sweep.hueSpan >= 40, `hueSpan ${sweep.hueSpan}`);
  assert.equal(sweep.stops[0].position, 0);
  assert.equal(sweep.stops[sweep.stops.length - 1].position, 1);
  for (const s of sweep.stops) assert.ok(s.oklch.c >= 0.08, `stop ${s.hex} is vivid`);
  assert.ok(sweep.recurrence >= 2, "similar ramps recur across pins");

  const ground = result.neutrals.find((n) => n.role === "ground");
  assert.ok(ground && ground.oklch.l < 0.25, "dark ground behind icons");
});

test("extraction is deterministic and never throws", async () => {
  const pins = await vividSubjectPins();
  const a = await extractPalette(pins);
  const b = await extractPalette(pins);
  assert.deepEqual(a, b);

  const broken = await extractPalette([Buffer.from("not an image"), Buffer.alloc(0)]);
  assert.equal(broken.sampledPins, 0);
  assert.deepEqual(broken.palette, []);
  assert.equal(broken.harmony, "neutral");

  const empty = await extractPalette([]);
  assert.equal(empty.sampledPins, 0);

  const mixed = await extractPalette([Buffer.from("junk"), ...(await gradientIconPins()).slice(0, 1)]);
  assert.equal(mixed.sampledPins, 1);
});
