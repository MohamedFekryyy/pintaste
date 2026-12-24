import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { measurePinMaterials, aggregateMaterials } from "../dist/taste/materials.js";

const S = 512;

function svg(body, size = S) {
  return sharp(
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${body}</svg>`),
  )
    .png()
    .toBuffer();
}

// Glossy 3D-style app icon: squircle with a multi-hue gradient, soft white
// specular highlights, on a light ground with a soft drop shadow.
function glossyIcon({ ground = "#eef0f6", hues = ["#ff3d7f", "#7a5cff", "#22d3ee"] } = {}) {
  return svg(`
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${hues[0]}"/>
        <stop offset="0.5" stop-color="${hues[1]}"/>
        <stop offset="1" stop-color="${hues[2]}"/>
      </linearGradient>
      <radialGradient id="h" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stop-color="#fff" stop-opacity="1"/>
        <stop offset="1" stop-color="#fff" stop-opacity="0"/>
      </radialGradient>
      <filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="16"/></filter>
    </defs>
    <rect width="${S}" height="${S}" fill="${ground}"/>
    <rect x="131" y="156" width="250" height="250" rx="60" fill="#1b1f3a" opacity="0.55" filter="url(#blur)"/>
    <rect x="131" y="131" width="250" height="250" rx="60" fill="url(#g)"/>
    <ellipse cx="200" cy="185" rx="36" ry="20" fill="url(#h)"/>
    <ellipse cx="318" cy="322" rx="18" ry="12" fill="url(#h)"/>
  `);
}

function flatSharpRect() {
  return svg(`<rect width="${S}" height="${S}" fill="#f4f1ea"/><rect x="96" y="136" width="320" height="240" fill="#1f3a93"/>`);
}

function lineDrawing() {
  return svg(`
    <rect width="${S}" height="${S}" fill="#ffffff"/>
    <g fill="none" stroke="#111" stroke-width="5">
      <path d="M60 400 Q 160 120 260 300 T 460 140"/>
      <circle cx="250" cy="220" r="120"/>
      <path d="M80 80 L 420 90 L 400 440 Z"/>
    </g>`);
}

function paperNoise() {
  // deterministic LCG so the test is stable
  let seed = 12345;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const raw = Buffer.alloc(S * S * 3);
  for (let i = 0; i < S * S; i++) {
    const v = 226 + Math.round((rand() + rand() + rand() - 1.5) * 40);
    raw[i * 3] = Math.max(0, Math.min(255, v));
    raw[i * 3 + 1] = Math.max(0, Math.min(255, v - 6));
    raw[i * 3 + 2] = Math.max(0, Math.min(255, v - 18));
  }
  return sharp(raw, { raw: { width: S, height: S, channels: 3 } }).png().toBuffer();
}

function shapeOnWhite(body) {
  return svg(`<rect width="${S}" height="${S}" fill="#ffffff"/>${body}`);
}

test("glossy gradient squircle reads as glossy, gradient-heavy, rounded, deep 3D render", async () => {
  const m = await measurePinMaterials(await glossyIcon());
  assert.ok(m, "metrics computed");
  assert.equal(m.isolatedSubject, true);
  assert.ok(m.glossiness >= 0.4, `glossiness ${m.glossiness}`);
  assert.ok(m.gradientShare >= 0.3, `gradientShare ${m.gradientShare}`);
  assert.ok(m.iridescence >= 0.3, `iridescence ${m.iridescence}`);
  assert.ok(m.depth >= 0.4, `depth ${m.depth}`);
  assert.ok(m.shadow > m.glow, `shadow ${m.shadow} vs glow ${m.glow}`);
  assert.ok(m.shape, "dominant shape measured");
  assert.ok(["squircle", "rounded"].includes(m.shape.shapeClass), `shape ${m.shape.shapeClass}`);
  // rx=60 on a 250px square -> radius ratio 0.24
  assert.ok(Math.abs(m.shape.cornerRadiusRatio - 0.24) < 0.06, `ratio ${m.shape.cornerRadiusRatio}`);
  assert.equal(m.mediumClass, "3d-render");
  assert.equal(m.finishClass, "glossy");
  assert.ok(m.centeredSubject >= 0.7, `centered ${m.centeredSubject}`);
});

test("flat matte sharp rectangle scores the opposite way", async () => {
  const m = await measurePinMaterials(await flatSharpRect());
  assert.ok(m);
  assert.ok(m.glossiness < 0.1, `glossiness ${m.glossiness}`);
  assert.ok(m.gradientShare < 0.05, `gradientShare ${m.gradientShare}`);
  assert.ok(m.iridescence < 0.1, `iridescence ${m.iridescence}`);
  assert.ok(m.depth < 0.1, `depth ${m.depth}`);
  assert.ok(m.flatShare > 0.7, `flatShare ${m.flatShare}`);
  assert.equal(m.shape?.shapeClass, "sharp");
  assert.ok(m.shape.cornerRadiusRatio < 0.05);
  assert.equal(m.finishClass, "matte");
  assert.notEqual(m.mediumClass, "3d-render");
  assert.ok(m.grainNoise < 0.1, `grain ${m.grainNoise}`);
});

test("noisy paper texture reads as grain/paper, not gloss or gradients", async () => {
  const m = await measurePinMaterials(await paperNoise());
  assert.ok(m);
  assert.ok(m.grainNoise >= 0.6, `grain ${m.grainNoise}`);
  assert.ok(m.glossiness < 0.1, `glossiness ${m.glossiness}`);
  assert.ok(m.gradientShare < 0.05, `gradientShare ${m.gradientShare}`);
  assert.ok(["paper", "grainy"].includes(m.finishClass), `finish ${m.finishClass}`);
  assert.equal(m.shape, null);
});

test("line drawing reads as line art without grain or gloss", async () => {
  const m = await measurePinMaterials(await lineDrawing());
  assert.ok(m);
  assert.ok(m.lineArt >= 0.6, `lineArt ${m.lineArt}`);
  assert.ok(m.grainNoise < 0.1, `grain ${m.grainNoise}`);
  assert.ok(m.glossiness < 0.1, `glossiness ${m.glossiness}`);
  const flat = await measurePinMaterials(await flatSharpRect());
  assert.ok(m.lineArt > flat.lineArt + 0.5);
});

test("corner radius estimation separates sharp, rounded, squircle and circle", async () => {
  const cases = [
    ['<rect x="106" y="106" width="300" height="300" fill="#0f766e"/>', "sharp"],
    ['<rect x="106" y="106" width="300" height="300" rx="30" fill="#0f766e"/>', "rounded"],
    ['<rect x="106" y="106" width="300" height="300" rx="72" fill="#0f766e"/>', "squircle"],
    ['<circle cx="256" cy="256" r="150" fill="#e11d48"/>', "pill/circle"],
    ['<rect x="56" y="196" width="400" height="120" rx="60" fill="#e11d48"/>', "pill/circle"],
  ];
  let previous = -1;
  for (const [body, expected] of cases.slice(0, 4)) {
    const m = await measurePinMaterials(await shapeOnWhite(body));
    assert.equal(m?.shape?.shapeClass, expected, `${expected}: got ${JSON.stringify(m?.shape)}`);
    assert.ok(m.shape.cornerRadiusRatio > previous, "radius ratio increases with rounding");
    previous = m.shape.cornerRadiusRatio;
  }
  const pill = await measurePinMaterials(await shapeOnWhite(cases[4][0]));
  assert.equal(pill?.shape?.shapeClass, "pill/circle");
});

test("a star is classified as an organic (non rounded-rect) form", async () => {
  const pts = [];
  for (let k = 0; k < 10; k++) {
    const r = k % 2 ? 70 : 170;
    const a = (Math.PI / 5) * k - Math.PI / 2;
    pts.push(`${(256 + r * Math.cos(a)).toFixed(1)},${(256 + r * Math.sin(a)).toFixed(1)}`);
  }
  const m = await measurePinMaterials(await shapeOnWhite(`<polygon points="${pts.join(" ")}" fill="#2563eb"/>`));
  assert.equal(m?.shape?.shapeClass, "organic");
});

test("a 2x2 grid of nearly touching tiles is measured per tile", async () => {
  const tiles = [
    [106, 106],
    [260, 106],
    [106, 260],
    [260, 260],
  ]
    .map(([x, y]) => `<rect x="${x}" y="${y}" width="146" height="146" rx="34" fill="#7c3aed"/>`)
    .join("");
  const m = await measurePinMaterials(await svg(`<rect width="${S}" height="${S}" fill="#101014"/>${tiles}`));
  assert.ok(m?.shape);
  assert.equal(m.shape.shapeCount, 4);
  assert.equal(m.shape.shapeClass, "squircle");
});

test("edge-to-edge scenes are not treated as isolated subjects", async () => {
  // a busy full-bleed pattern of random colored blocks (no uniform border)
  let seed = 7;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  let body = "";
  for (let y = 0; y < S; y += 32) {
    for (let x = 0; x < S; x += 32) {
      const c = `rgb(${Math.floor(rand() * 255)},${Math.floor(rand() * 255)},${Math.floor(rand() * 255)})`;
      body += `<rect x="${x}" y="${y}" width="32" height="32" fill="${c}"/>`;
    }
  }
  const m = await measurePinMaterials(await svg(body));
  assert.ok(m);
  assert.equal(m.isolatedSubject, false);
  assert.equal(m.shape, null);
  assert.equal(m.depth, 0);
});

test("EXIF orientation is honoured and the result is rotation-consistent", async () => {
  const base = await glossyIcon();
  const rotatedWithExif = await sharp(base).rotate(90).jpeg({ quality: 95 }).toBuffer();
  const tagged = await sharp(rotatedWithExif).withMetadata({ orientation: 8 }).jpeg({ quality: 95 }).toBuffer();
  const a = await measurePinMaterials(await sharp(base).jpeg({ quality: 95 }).toBuffer());
  const b = await measurePinMaterials(tagged);
  assert.ok(a && b);
  assert.equal(b.shape?.shapeClass, a.shape?.shapeClass);
  assert.ok(b.shadow > b.glow, "drop shadow still reads as below the subject after auto-rotation");
});

test("never throws on garbage, empty or tiny input", async () => {
  assert.equal(await measurePinMaterials(Buffer.from("not an image")), null);
  assert.equal(await measurePinMaterials(Buffer.alloc(0)), null);
  const tiny = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#ff0000" } }).png().toBuffer();
  const res = await measurePinMaterials(tiny);
  assert.ok(res === null || typeof res.glossiness === "number");
  const transparent = await sharp({
    create: { width: 200, height: 200, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .png()
    .toBuffer();
  const t = await measurePinMaterials(transparent);
  assert.ok(t, "transparent PNG is flattened, not rejected");
});

test("aggregateMaterials votes board-level classes and handles empty input", async () => {
  const empty = aggregateMaterials([]);
  assert.equal(empty.sampleCount, 0);
  assert.equal(empty.mediumClass, "mixed");
  assert.equal(empty.shapeClass, "none");
  assert.equal(empty.cornerRadiusRatio, null);

  const glossyBoard = [];
  for (const hues of [
    ["#ff3d7f", "#7a5cff", "#22d3ee"],
    ["#f97316", "#ec4899", "#8b5cf6"],
    ["#22c55e", "#06b6d4", "#3b82f6"],
  ]) {
    glossyBoard.push(await measurePinMaterials(await glossyIcon({ hues })));
  }
  const flatBoard = [
    await measurePinMaterials(await flatSharpRect()),
    await measurePinMaterials(await lineDrawing()),
    await measurePinMaterials(await paperNoise()),
  ];
  const g = aggregateMaterials(glossyBoard);
  const f = aggregateMaterials(flatBoard);
  assert.equal(g.sampleCount, 3);
  assert.equal(g.mediumClass, "3d-render");
  assert.equal(g.finishClass, "glossy");
  assert.ok(["squircle", "rounded"].includes(g.shapeClass));
  assert.ok(g.glossiness > f.glossiness + 0.3);
  assert.ok(g.gradientShare > f.gradientShare + 0.2);
  assert.ok(g.depth > f.depth + 0.3);
  assert.ok(g.roundness > 0.3);
  assert.ok(f.grainNoise > g.grainNoise);
  assert.ok(f.lineArt > g.lineArt);
  assert.notEqual(f.finishClass, "glossy");
});

// 5x7 bitmap letters, so text measurements do not depend on the fonts installed on the machine
const LETTERS = {
  A: "01110100011000111111100011000110001",
  E: "11111100001000011110100001000011111",
  H: "10001100011000111111100011000110001",
  L: "10000100001000010000100001000011111",
  N: "10001110011010110011100011000110001",
  O: "01110100011000110001100011000101110",
  R: "11110100011000111110101001001010001",
  S: "01111100001000001110000010000111110",
  T: "11111001000010000100001000010000100",
};

function write(text, x, y, px, fill) {
  let d = "";
  [...text].forEach((letter, i) => {
    const bits = LETTERS[letter];
    if (!bits) return;
    for (let k = 0; k < 35; k++) {
      if (bits[k] === "1") d += `M${x + (i * 6 + (k % 5)) * px} ${y + Math.floor(k / 5) * px}h${px}v${px}h${-px}z`;
    }
  });
  return `<path d="${d}" fill="${fill}"/>`;
}

function page(width, height, body) {
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`))
    .png()
    .toBuffer();
}

function dashboard({ ground, panel, line, ink, soft, accent }) {
  const labels = ["HOTELS", "ORSON", "TOTAL", "SALES", "NOTES", "STORE", "ALERTS", "SHARE"];
  let body = `<rect width="736" height="552" fill="${ground}"/><rect width="150" height="552" fill="${panel}"/>`;
  labels.forEach((t, i) => (body += write(t, 24, 40 + i * 58, 1.3, i === 1 ? accent : soft)));
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const x = 170 + c * 138;
      const y = 22 + r * 130;
      body += `<rect x="${x}" y="${y}" width="124" height="114" rx="12" fill="${panel}" stroke="${line}"/>`;
      body += write(labels[(r + c) % 8], x + 14, y + 16, 1.2, soft);
      body += write(labels[(r * 3 + c) % 8], x + 14, y + 44, 1.8, ink);
      body += write(labels[(r + c * 3) % 8], x + 14, y + 84, 1.2, accent);
    }
  }
  return page(736, 552, body);
}

const lightDashboard = () =>
  dashboard({ ground: "#eef0f6", panel: "#ffffff", line: "#dfe3ec", ink: "#1c2333", soft: "#6b7385", accent: "#3057e1" });
const darkDashboard = () =>
  dashboard({ ground: "#10131c", panel: "#1b2030", line: "#2c3348", ink: "#f2f4fa", soft: "#9aa3b8", accent: "#5fd3a5" });

function poster() {
  let body = `<rect width="564" height="800" fill="#e63322"/>`;
  body += write("NEAR", 30, 40, 20, "#ffffff") + write("LOST", 30, 210, 20, "#ffffff");
  for (let i = 0; i < 6; i++) body += write("THE SHORT NOTES ON LETTERS AT REST", 30, 620 + i * 20, 1.4, "#ffffff");
  return page(564, 800, body);
}

function flatScene() {
  return page(
    736,
    552,
    `<rect width="736" height="552" fill="#ffd9a0"/><circle cx="560" cy="130" r="60" fill="#ff7a59"/>
     <path d="M0 420Q200 300 400 420T736 400V552H0Z" fill="#2a9d8f"/><path d="M0 480Q250 380 500 480T736 470V552H0Z" fill="#264653"/>
     <circle cx="300" cy="230" r="40" fill="#8d5b4c"/><path d="M250 280Q300 250 350 280L370 420H230Z" fill="#e76f51"/>`,
  );
}

test("small interface labels are counted as text rows, and a drawing has none", async () => {
  const ui = await measurePinMaterials(await lightDashboard());
  const scene = await measurePinMaterials(await flatScene());
  assert.ok(ui && scene);
  assert.ok(ui.textGlyphs >= 200, `glyphs ${ui.textGlyphs}`);
  assert.ok(ui.textSpread >= 0.3, `spread ${ui.textSpread}`);
  assert.ok(ui.shortRowShare >= 0.8, `short rows ${ui.shortRowShare}`);
  assert.ok(scene.textGlyphs <= 6, `glyphs ${scene.textGlyphs}`);
});

test("light and dark interfaces, posters and flat drawings get different media", async () => {
  const cases = [
    [lightDashboard, "ui"],
    [darkDashboard, "ui"],
    [poster, "typography"],
    [flatScene, "illustration"],
  ];
  for (const [make, expected] of cases) {
    const m = await measurePinMaterials(await make());
    assert.equal(m?.mediumClass, expected, JSON.stringify(m?.mediumScores));
    const total = Object.values(m.mediumScores).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(total - 1) < 0.01, `scores add up to ${total}`);
  }
});
