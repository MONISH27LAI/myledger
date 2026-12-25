// Draws the app icon, and the fanned pages used inside the app. Run: node scripts/make-icons.mjs
//
// An open book seen from its spine, its fanned pages making a rising sun, over
// the double rule that closes off a total in a ledger.
import { writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";

const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toScreen = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
/** Colours are mixed in linear light, so gradients stay clean. */
const colour = (hex) => [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp = (v) => Math.max(0, Math.min(1, v));

const CLOTH = { top: colour("#17674c"), bottom: colour("#052019"), glow: colour("#2f8a64") };
/** From the page in the middle to the ones lying flat */
const PAGES = ["#fff4e4", "#ffe0bf", "#fdbf92", "#f69a68", "#ea7644", "#d2562c"].map(colour);
const FOLD = colour("#6d2410");
const EDGE = colour("#ffe9d2");
const RULE = colour("#fff0dd");

// Measured on a 100-unit square
const SPINE = { x: 50, y: 63.5 };
const RADIUS = 40;
const COUNT = 11;
const BEND = 0.62;
const RULES = [[69.6, 2.5], [74.9, 2.5]];
const RULE_START = 22;

function pageAt(x, y) {
  const dx = x - SPINE.x;
  const dy = SPINE.y - y;
  const r = Math.hypot(dx, dy);
  if (dy < 0 || r > RADIUS) return null;
  // Pages leave the spine upright and bend outwards.
  const spread = 1 - BEND * (1 - r / RADIUS) ** 1.6;
  const angle = Math.PI / 2 + (Math.atan2(dy, dx) - Math.PI / 2) / spread;
  if (angle < 0 || angle > Math.PI) return null;
  const width = Math.PI / COUNT;
  const index = Math.min(COUNT - 1, Math.floor(angle / width));
  // Straight page ends give the outline its facets.
  if (r > (RADIUS * Math.cos(width / 2)) / Math.cos(angle - (index + 0.5) * width)) return null;

  const middle = (COUNT - 1) / 2;
  const side = Math.abs(index - middle) / middle;
  const step = side * (PAGES.length - 1);
  const low = Math.min(PAGES.length - 2, Math.floor(step));
  let c = mix(PAGES[low], PAGES[low + 1], step - low);
  if (index !== middle) {
    // Each page lies under its neighbour nearer the middle, which shades it.
    const across = angle / width - index;
    const away = index < middle ? 1 - across : across;
    c = mix(c, FOLD, 0.42 * Math.exp(-away * 4.5));
    c = mix(c, EDGE, 0.3 * clamp((away - 0.72) / 0.28) ** 2);
  }
  c = mix(c, FOLD, 0.5 * Math.exp((-r / RADIUS) * 9));
  return dx > 0 ? c.map((v) => v * (1 - (0.12 * dx) / RADIUS)) : c;
}

function colourAt(x, y) {
  const page = pageAt(x, y);
  if (page) return page;
  if (x >= RULE_START && x <= 100 - RULE_START && RULES.some(([top, height]) => y >= top && y < top + height)) return RULE;
  const cloth = mix(CLOTH.top, CLOTH.bottom, clamp((y * 0.88 + x * 0.12) / 100) ** 0.9);
  const fromSun = Math.hypot(x - SPINE.x, y - SPINE.y + 8) / 50;
  const lit = mix(cloth, CLOTH.glow, 0.42 * Math.exp(-(fromSun ** 2) * 2.2) * (y < SPINE.y ? 1 : Math.exp((SPINE.y - y) / 9)));
  let shadow = 0;
  for (let drop = 0.5; drop < 4.5; drop += 0.5) {
    if (pageAt(SPINE.x + (x - SPINE.x) * (1 + drop * 0.014), y - drop)) shadow += 0.085;
  }
  return mix(lit, CLOTH.bottom, shadow);
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** `at` returns a colour, or null for clear. Measured in pixels. */
function png(width, height, at, clear = false) {
  const samples = 4;
  const bytes = clear ? 4 : 3;
  const line = width * bytes;
  const pixels = Buffer.alloc(line * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const total = [0, 0, 0];
      let filled = 0;
      for (let s = 0; s < samples ** 2; s++) {
        const c = at(x + ((s % samples) + 0.5) / samples, y + (Math.floor(s / samples) + 0.5) / samples);
        if (!c) continue;
        filled++;
        c.forEach((v, i) => (total[i] += v));
      }
      const start = y * line + x * bytes;
      if (filled) total.forEach((v, i) => (pixels[start + i] = toScreen(v / filled)));
      if (clear) pixels[start + 3] = Math.round((255 * filled) / samples ** 2);
    }
  }
  // Each row is stored as its difference from the row above, which packs gradients well.
  const rows = Buffer.alloc((line + 1) * height);
  for (let y = 0; y < height; y++) {
    rows[y * (line + 1)] = 2;
    for (let i = 0; i < line; i++) rows[y * (line + 1) + 1 + i] = pixels[y * line + i] - (y ? pixels[(y - 1) * line + i] : 0);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, clear ? 6 : 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

for (const [name, size] of [["apple-touch-icon", 180], ["icon-192", 192], ["icon-512", 512]]) {
  const scale = 100 / size;
  writeFileSync(new URL(`../public/${name}.png`, import.meta.url), png(size, size, (x, y) => colourAt(x * scale, y * scale)));
}

const FAN_WIDTH = 900;
const scale = (RADIUS * 2) / FAN_WIDTH;
writeFileSync(
  new URL("../src/ui/fan.png", import.meta.url),
  png(FAN_WIDTH, FAN_WIDTH / 2, (x, y) => pageAt(SPINE.x - RADIUS + x * scale, SPINE.y - RADIUS + y * scale), true),
);
