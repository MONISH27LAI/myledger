// Draws the app icon, and the fanned pages used inside the app. Run: node scripts/make-icons.mjs
//
// An open book seen from its spine, its fanned pages making a rising sun, over
// the double rule that closes off a total in a ledger.
import { writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import {
  clamp, colour, COUNT, FOLD, mix, PAGE_ANGLE, pageColour, pageEnd, RIGHT_SHADE, spineShade, spread, toScreen,
} from "../src/ui/bookShape.ts";

const CLOTH = { top: colour("#17674c"), bottom: colour("#052019"), glow: colour("#2f8a64") };
const RULE = colour("#fff0dd");

// Measured on a 100-unit square
const SPINE = { x: 50, y: 63.5 };
const RADIUS = 40;
const RULES = [[69.6, 2.5], [74.9, 2.5]];
const RULE_START = 22;

function pageAt(x, y) {
  const dx = x - SPINE.x;
  const dy = SPINE.y - y;
  const r = Math.hypot(dx, dy) / RADIUS;
  if (dy < 0 || r > 1) return null;
  const angle = Math.PI / 2 + (Math.atan2(dy, dx) - Math.PI / 2) / spread(r);
  if (angle < 0 || angle > Math.PI) return null;
  const index = Math.min(COUNT - 1, Math.floor(angle / PAGE_ANGLE));
  const across = angle / PAGE_ANGLE - index;
  if (r > pageEnd(across)) return null;
  const c = mix(pageColour(index, across), FOLD, spineShade(r));
  return dx > 0 ? c.map((v) => v * (1 - (RIGHT_SHADE * dx) / RADIUS)) : c;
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

/** Computers show an icon exactly as it is, so theirs has its own rounded corners. */
const CORNER = 22;
function inRoundedSquare(x, y) {
  const dx = Math.max(CORNER - x, x - (100 - CORNER), 0);
  const dy = Math.max(CORNER - y, y - (100 - CORNER), 0);
  return Math.hypot(dx, dy) <= CORNER;
}

/** Android may cut an icon to a circle 80 across, so its book is drawn smaller. */
const SMALLER = 0.86;

const FULL = colourAt;
const ROUNDED = (x, y) => (inRoundedSquare(x, y) ? colourAt(x, y) : null);
const CUTTABLE = (x, y) => colourAt(50 + (x - 50) / SMALLER, 50 + (y - 50) / SMALLER);
for (const [name, size, at] of [
  ["apple-touch-icon", 180, FULL], ["icon-192", 192, ROUNDED], ["icon-512", 512, ROUNDED], ["icon-maskable-512", 512, CUTTABLE],
]) {
  const scale = 100 / size;
  writeFileSync(new URL(`../public/${name}.png`, import.meta.url), png(size, size, (x, y) => at(x * scale, y * scale), at === ROUNDED));
}

const FAN_WIDTH = 900;
const scale = (RADIUS * 2) / FAN_WIDTH;
writeFileSync(
  new URL("../src/ui/fan.png", import.meta.url),
  png(FAN_WIDTH, FAN_WIDTH / 2, (x, y) => pageAt(SPINE.x - RADIUS + x * scale, SPINE.y - RADIUS + y * scale), true),
);
