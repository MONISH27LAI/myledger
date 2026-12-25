import { useEffect, useRef } from "react";
import { clamp, colour, css, FOLD, mix, type Colour } from "./bookShape";
import fan from "./fan.png";

/*
 * Shown when the right PIN opens a book: books and loose ledger pages spiral out
 * from the sunrise book and circle it while it turns full circle on its spine. Then
 * they fly off past the edges of the screen, and it settles into its place on the
 * first page.
 *
 * Everything is placed in three dimensions and drawn from back to front. The
 * circle has a radius of 1, x runs right, y up and z towards the viewer.
 */

const ALL_MS = 3200;
/** Shares of that time */
const ARRIVE = 0.36;
const LEAVE = 0.68;
const GONE = 0.93;
const TURN = { from: 0.16, to: 0.74 };
/** Fading copies behind the turning book, and the share of time between them */
const TRAIL = 9;
const TRAIL_STEP = 0.007;
/** How far away the viewer stands */
const EYE = 4.4;
const STRIPS = 9;

type Point = [x: number, y: number, z: number];
type Place = (p: Point) => Point;

const CREAM = colour("#fff4e4");
const SHADE = colour("#0a3b2c");
const RULE = colour("#7fa795");
const TOTAL = colour("#0d5c46");
const MARGIN = colour("#ea7644");
const COVERS = ["#d2562c", "#f0a06a", "#1f7f5e", "#8f3418", "#f7d3a6", "#2f9a74", "#e2703f"].map(colour);

const add = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Point): Point => {
  const length = Math.hypot(...a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};
/** Turns about z, then x, then y */
function turn(aboutX: number, aboutY: number, aboutZ: number): Place {
  const cx = Math.cos(aboutX), sx = Math.sin(aboutX);
  const cy = Math.cos(aboutY), sy = Math.sin(aboutY);
  const cz = Math.cos(aboutZ), sz = Math.sin(aboutZ);
  return ([x, y, z]) => {
    const x1 = x * cz - y * sz;
    const y1 = x * sz + y * cz;
    const z1 = y1 * sx + z * cx;
    return [x1 * cy + z1 * sy, y1 * cx - z * sx, z1 * cy - x1 * sy];
  };
}
/** The circle is tilted, so its near side passes below the sunrise book and its far side behind. */
const BOOK_TILT = turn(0.66, 0, -0.14);
const TILT = { page: turn(0.34, 0, -0.14), closed: BOOK_TILT, flying: BOOK_TILT };
const LIGHT = unit([-0.45, 0.75, 0.9]);

const easeOut = (x: number) => 1 - (1 - clamp(x)) ** 3;
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
/** One full circle that starts and stops without a jolt: even its acceleration begins and ends at nothing. */
const turnAt = (time: number) => {
  const x = clamp((time - TURN.from) / (TURN.to - TURN.from));
  return 2 * Math.PI * x ** 3 * (x * (6 * x - 15) + 10);
};

/** Draws flat pieces of one book or page, dimmed when it is far away. */
class Brush {
  constructor(
    private readonly context: CanvasRenderingContext2D,
    private readonly size: number,
    private readonly place: Place,
    private readonly haze: number,
  ) {}

  private flat(p: Point): [number, number] {
    const [x, y, z] = this.place(p);
    const near = (EYE / Math.max(1.3, EYE - z)) * this.size;
    return [x * near, -y * near];
  }

  /** Which way a piece faces, and how much of its front the viewer sees: below 0, its back. */
  facing(a: Point, b: Point, c: Point): { normal: Point; seen: number } {
    const [p, q, r] = [this.place(a), this.place(b), this.place(c)];
    const normal = unit(cross(minus(q, p), minus(r, p)));
    return { normal, seen: dot(normal, minus([0, 0, EYE], p)) };
  }

  private ink(c: Colour, normal?: Point): string {
    const lit = normal ? 0.5 + 0.5 * Math.max(0, dot(normal, LIGHT)) : 1;
    return css(mix(c.map((v) => v * lit), SHADE, this.haze));
  }

  fill(points: Point[], c: Colour, normal?: Point): void {
    const { context } = this;
    context.beginPath();
    for (const p of points) context.lineTo(...this.flat(p));
    context.closePath();
    context.fillStyle = context.strokeStyle = this.ink(c, normal);
    context.fill();
    // Covers the hairline between neighbouring pieces
    context.lineWidth = 0.6;
    context.stroke();
  }

  line(points: Point[], c: Colour, width: number, closed = false): void {
    const { context } = this;
    context.beginPath();
    for (const p of points) context.lineTo(...this.flat(p));
    if (closed) context.closePath();
    context.strokeStyle = this.ink(c);
    context.lineWidth = Math.max(0.5, width * this.size);
    context.stroke();
  }
}

/** Points along a line, close enough together to follow a curved page */
const along = (from: number, to: number) => Array.from({ length: STRIPS + 1 }, (_, i) => from + ((to - from) * i) / STRIPS);

/** A ledger page with a margin, ruled lines and a double line under the total, rippling as it flies */
function drawPage(brush: Brush, ripple: number): void {
  const [width, height] = [0.36, 0.48];
  const at = (u: number, v: number): Point => [
    (v - 0.5) * width, (0.5 - u) * height, 0.055 * Math.sin(u * 3.6 + ripple) + 0.03 * Math.sin(v * 2.6 + ripple * 0.7),
  ];
  const step = 1 / STRIPS;
  let front = 0;
  for (let i = 0; i < STRIPS; i++) {
    const [top, end] = [i * step, (i + 1) * step];
    const { normal, seen } = brush.facing(at(top, 0), at(end, 0), at(top, 1));
    front += Math.sign(seen);
    brush.fill([at(top, 0), at(top, 0.5), at(top, 1), at(end, 1), at(end, 0.5), at(end, 0)], CREAM, seen > 0 ? normal : [-normal[0], -normal[1], -normal[2]]);
  }
  // Only a page that is turned to the viewer all the way down shows its writing.
  if (front < STRIPS) return;
  const rule = (u: number, from: number, to: number, c: Colour, thick: number) => brush.line([at(u, from), at(u, (from + to) / 2), at(u, to)], c, thick);
  rule(0.1, 0.1, 0.5, TOTAL, 0.022);
  for (let u = 0.22; u < 0.75; u += 0.09) {
    rule(u, 0.1, 0.62, RULE, 0.007);
    rule(u, 0.74, 0.92, RULE, 0.01);
  }
  brush.line(along(0.17, 0.92).map((u) => at(u, 0.68)), MARGIN, 0.006);
  rule(0.84, 0.72, 0.94, TOTAL, 0.01);
  rule(0.875, 0.72, 0.94, TOTAL, 0.01);
}

/** A closed book with a sun and a double rule on its cover, as on the app's icon */
function drawClosedBook(brush: Brush, cover: Colour): void {
  const [w, h, d] = [0.19, 0.26, 0.052];
  const mark = mix(CREAM, cover, 0.12);
  /** A side of the book, from its middle and the two directions along it */
  const side = (middle: Point, right: Point, up: Point) => {
    const at = (x: number, y: number): Point => [0, 1, 2].map((i) => middle[i]! + right[i]! * x + up[i]! * y) as Point;
    const corners = (x: number, y: number) => [at(-x, -y), at(x, -y), at(x, y), at(-x, y)];
    const { normal, seen } = brush.facing(at(-1, -1), at(1, -1), at(-1, 1));
    return seen > 0 ? { at, corners, normal } : null;
  };
  for (const front of [1, -1]) {
    const face = side([0, 0, front * d], [front * w, 0, 0], [0, h, 0]);
    if (!face) continue;
    brush.fill(face.corners(1, 1), cover, face.normal);
    brush.line(face.corners(0.82, 0.86), mark, 0.008, true);
    if (front < 0) continue;
    const arc = along(0, Math.PI).map((a) => face.at(0.5 * Math.cos(a), 0.02 + 0.37 * Math.sin(a)));
    brush.fill(arc, mark, face.normal);
    for (let a = 1; a < 5; a++) {
      const angle = (a * Math.PI) / 5;
      brush.line([face.at(0, 0.02), face.at(0.5 * Math.cos(angle), 0.02 + 0.37 * Math.sin(angle))], cover, 0.007);
    }
    for (const y of [-0.14, -0.24]) brush.line([face.at(-0.4, y), face.at(0.4, y)], mark, 0.011);
  }
  const spine = side([-w, 0, 0], [0, 0, d], [0, h, 0]);
  if (spine) {
    brush.fill(spine.corners(1, 1), cover, spine.normal);
    for (const y of [-0.7, -0.6, 0.6, 0.7]) brush.line([spine.at(-1, y), spine.at(1, y)], mark, 0.008);
  }
  const edges = [
    side([w, 0, 0], [0, 0, -d], [0, h, 0]),
    side([0, h, 0], [0, 0, d], [w, 0, 0]),
    side([0, -h, 0], [0, 0, -d], [w, 0, 0]),
  ];
  for (const edge of edges) {
    if (!edge) continue;
    brush.fill(edge.corners(1, 1), cover, edge.normal);
    brush.fill(edge.corners(0.68, 0.95), CREAM, edge.normal);
    for (const x of [-0.3, 0.05, 0.4]) brush.line([edge.at(x, -0.95), edge.at(x, 0.95)], mix(CREAM, FOLD, 0.25), 0.003);
  }
}

/** An open book beating its covers like wings */
function drawFlyingBook(brush: Brush, cover: Colour, beat: number): void {
  const lift = 0.34 + 0.42 * Math.sin(beat);
  const wing = (hand: number, reach: number, depth: number, drop: number) => (u: number, v: number): Point => {
    const angle = lift * (0.45 + 0.75 * u);
    return [hand * reach * u * Math.cos(angle), reach * u * Math.sin(angle) + 0.045 * Math.sin(u * Math.PI) - drop, (v - 0.5) * depth];
  };
  const step = 1 / STRIPS;
  const hands = [1, -1].map((hand) => {
    const outside = wing(hand, 0.31, 0.46, 0.022);
    return { hand, outside, inside: wing(hand, 0.29, 0.42, 0), seen: brush.facing(outside(0, 0), outside(1, 0), outside(0, 1)).seen * -hand };
  });
  // The wing seen from below is the nearer one.
  for (const { hand, outside, inside } of hands.sort((a, b) => b.seen - a.seen)) {
    const strips = along(0, 1).slice(0, -1).map((u) => {
      const end = u + step;
      const { normal, seen } = brush.facing(inside(u, 0), inside(end, 0), inside(u, 1));
      const up = normal.map((n) => n * -hand) as Point;
      return { u, end, up, open: seen * -hand > 0 };
    });
    for (const { u, end, up, open } of strips) {
      const lit = open ? up : (up.map((n) => -n) as Point);
      brush.fill([outside(u, 0), outside(end, 0), outside(end, 1), outside(u, 1)], cover, lit);
    }
    for (const { u, end, up, open } of strips) {
      if (!open) continue;
      const page = mix(CREAM, FOLD, 0.34 * Math.exp(-u * 7));
      brush.fill([inside(u, 0), inside(end, 0), inside(end, 1), inside(u, 1)], page, up);
    }
    if (strips.some((s) => !s.open)) continue;
    for (let v = 0.2; v < 0.85; v += 0.12) brush.line(along(0.2, 0.88).map((u) => inside(u, v)), RULE, 0.006);
  }
}

interface Flyer {
  kind: "page" | "closed" | "flying";
  cover: Colour;
  angle: number;
  radius: number;
  /** -1 to 1, from the bottom of the screen to the top */
  height: number;
  speed: number;
  scale: number;
  /** Sets its own rhythm */
  phase: number;
}

const part = (n: number) => n - Math.floor(n);
const FLYERS: Flyer[] = [
  ...Array.from({ length: 7 }, (_, i): Flyer => ({
    kind: i % 2 ? "flying" : "closed", cover: COVERS[i]!, angle: (i / 7) * 2 * Math.PI, radius: 0.98 + 0.1 * (i % 2),
    height: 0.16 * Math.sin(i * 2.4), speed: 1, scale: 1.05, phase: i * 1.7,
  })),
  // Steps of the golden ratio spread the pages evenly without a visible pattern.
  ...Array.from({ length: 16 }, (_, i): Flyer => ({
    kind: "page", cover: CREAM, angle: part(i * 0.618) * 2 * Math.PI, radius: 1.12 + 0.5 * part(i * 0.414),
    // Above and below the middle, which belongs to the sunrise book
    height: (i % 2 ? 1 : -1) * (0.3 + 0.7 * ((i + 0.5) / 16)), speed: 0.82 + 0.3 * part(i * 0.732), scale: 0.72 + 0.3 * part(i * 0.236), phase: i * 2.1,
  })),
];

/** The sunrise book's middle and width, measured from the middle of the screen */
interface Spot {
  x: number;
  y: number;
  wide: number;
}
const between = (a: Spot, b: Spot, t: number): Spot => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, wide: a.wide + (b.wide - a.wide) * t });

interface Scene {
  context: CanvasRenderingContext2D;
  width: number;
  height: number;
  sun: HTMLImageElement;
  /** Where the sunrise book was on the PIN screen, and where it goes on the first page */
  from: DOMRect | null;
  to: DOMRect | null;
}

function draw({ context, width, height, sun, from, to }: Scene, time: number): void {
  const size = Math.min(width * 0.36, height * 0.26);
  const tallest = Math.min(2.6, (height * 0.46) / size);
  const leaving = clamp((time - LEAVE) / (GONE - LEAVE)) ** 2;
  // Its spine is the middle of the circle.
  const middle: Spot = { x: 0, y: -size * 0.3, wide: size * 1.2 };
  const spot = (r: DOMRect | null): Spot => (r ? { x: r.x + r.width / 2 - width / 2, y: r.y + r.height / 2 - height / 2, wide: r.width } : middle);
  const rising = between(spot(from), middle, smooth(time / ARRIVE));
  const book = time < LEAVE ? rising : between(middle, spot(to), smooth((time - LEAVE) / (GONE - LEAVE)));
  context.clearRect(0, 0, width, height);
  context.save();
  // The circle forms around the spine of the sunrise book, wherever that has got to.
  const spineY = (s: Spot) => s.y + s.wide / 4;
  context.translate(width / 2 + rising.x, height / 2 + spineY(rising));
  context.lineJoin = "round";

  const glow = context.createRadialGradient(0, 0, 0, 0, 0, size * 2.1);
  const bright = easeOut(time / ARRIVE) * (0.85 + 0.15 * Math.sin(time * 9)) * (1 - smooth((time - LEAVE) / 0.14));
  for (const [stop, alpha] of [[0, 0.5], [0.4, 0.2], [1, 0]] as const) glow.addColorStop(stop, `rgb(249 171 120 / ${alpha * bright})`);
  context.fillStyle = glow;
  context.fillRect(-width, -height, width * 2, height * 2);

  const placed = FLYERS.map((flyer, i) => {
    const here = easeOut((time - i * 0.006) / ARRIVE);
    const angle = flyer.angle + flyer.speed * 2 * Math.PI * (time + 0.1 * easeOut(time * 2)) - (1 - here) * 1.8;
    const radius = flyer.radius * (0.08 + 0.92 * here);
    const y = flyer.height * (flyer.kind === "page" ? tallest : 1) * here + 0.05 * Math.sin(time * 8 + flyer.phase);
    const centre = TILT[flyer.kind]([radius * Math.cos(angle), y, -radius * Math.sin(angle)]);
    // Straight out, whichever side it is on, and far enough to clear the edge
    const [outX, outY] = unit([centre[0], centre[1], 0]);
    return { flyer, centre: add(centre, [outX * leaving * 3.4, outY * leaving * 4.6, 0]), angle, scale: flyer.scale * here };
  }).sort((a, b) => a.centre[2] - b.centre[2]);

  const drawAll = (items: typeof placed) => {
    for (const { flyer: { kind, cover, phase }, centre, angle, scale } of items) {
      if (scale < 0.02) continue;
      const sway = Math.sin(time * 5 + phase);
      const [x, y, z]: Point =
        kind === "flying" ? [0.75 + 0.15 * sway, angle * 0.5 + phase, 0.25 * sway]
        : kind === "closed" ? [0.18 + 0.2 * sway, 0.5 * Math.sin(angle + phase) - 0.25, 0.22 * Math.cos(time * 4 + phase)]
        : [0.35 * sway, 0.85 * Math.sin(angle + phase), 0.5 * Math.sin(time * 4 + phase * 1.3)];
      const turnItem = turn(x, kind === "flying" ? 0.5 * Math.sin(y) : y, z);
      const place: Place = (p) => add(turnItem([p[0] * scale, p[1] * scale, p[2] * scale]), centre);
      const brush = new Brush(context, size, place, 0.62 * clamp((0.5 - centre[2]) / 2.1));
      if (kind === "page") drawPage(brush, time * 11 + phase);
      else if (kind === "closed") drawClosedBook(brush, cover);
      else drawFlyingBook(brush, cover, time * 17 + phase);
    }
  };
  drawAll(placed.filter((p) => p.centre[2] < 0));
  if (sun.complete && sun.naturalWidth) {
    const { x, wide } = book;
    const angle = turnAt(time);
    context.save();
    context.translate(x - rising.x, spineY(book) - spineY(rising));
    for (let i = TRAIL; i >= 0; i--) {
      const then = turnAt(time - i * TRAIL_STEP);
      if (i && angle - then < 0.01 * i) continue;
      context.save();
      context.globalAlpha = i ? 0.2 * (1 - i / (TRAIL + 1)) : 1;
      context.rotate(then);
      context.drawImage(sun, -wide / 2, -wide / 2, wide, wide / 2);
      context.restore();
    }
    context.restore();
  }
  drawAll(placed.filter((p) => p.centre[2] >= 0));
  context.restore();
}

/** `from` is where the sunrise book stood on the PIN screen. A tap ends the show at once. */
export function CirclingBooks({ from, onDone }: { from: DOMRect | null; onDone: () => void }) {
  const cloth = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return done.current();
    const sun = new Image();
    sun.src = fan;
    // Two dots a point is as sharp as moving things look, and keeps older phones smooth.
    const ratio = Math.min(devicePixelRatio, 2);
    const to = document.querySelector(".cover .sun")?.getBoundingClientRect() ?? null;
    let start = 0;
    let frame = requestAnimationFrame(function step(now) {
      start ||= now;
      const time = clamp((now - start) / ALL_MS);
      const { clientWidth: width, clientHeight: height } = element;
      const [across, down] = [Math.round(width * ratio), Math.round(height * ratio)];
      if (element.width !== across || element.height !== down) {
        element.width = across;
        element.height = down;
        context.scale(ratio, ratio);
      }
      draw({ context, width, height, sun, from, to }, time);
      cloth.current!.style.opacity = String(1 - smooth((time - LEAVE - 0.05) / (GONE - LEAVE - 0.05)));
      element.style.opacity = String(1 - smooth((time - GONE) / (1 - GONE)));
      element.parentElement!.classList.toggle("landed", time >= GONE);
      if (time < 1) frame = requestAnimationFrame(step);
      else done.current();
    });
    return () => cancelAnimationFrame(frame);
  }, [from]);

  return (
    <div className="circling" aria-hidden="true" onPointerDown={onDone}>
      <div ref={cloth} />
      <canvas ref={canvas} />
    </div>
  );
}
