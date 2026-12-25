import { useEffect, useRef, useState } from "react";
import { googleReturnFor } from "../storage/google";
import { clamp, COUNT, css, FOLD, PAGE_ANGLE, pageColour, pageEnd, RIGHT_SHADE, spineShade, spread } from "./bookShape";
import fan from "./fan.png";
import { wantsMotion } from "./platform";

const PAGES_MS = 1500;
const ALL_MS = 2000;
/** How thick the closed book is, against pages of length 1 */
const THICKNESS = 0.2;
/** Shares of the time by which the middle pages wait for the covers, and page tips trail behind the spine */
const WAIT = 0.16;
const TRAIL = 0.2;
const STRIPS = 9;
const POINTS = 14;

let opened = false;

/** Once each time the app starts. */
export function shouldOpen(): boolean {
  const first = !opened;
  opened = true;
  // Someone coming back from Google is half way through something.
  return first && wantsMotion() && !googleReturnFor();
}

/** Gathers speed gently, then takes its time to come to rest. */
const ease = (x: number) => 1 - (1 - clamp(x) ** 1.7) ** 3.2;

/**
 * Where a point of a page is. `u` counts pages from the right, `r` is the distance
 * from the spine, and `time` runs from 0, a closed book standing up, to 1, open.
 */
function place(u: number, r: number, time: number): [x: number, y: number] {
  const lean = u * PAGE_ANGLE - Math.PI / 2;
  const cover = Math.abs(lean) / (Math.PI / 2);
  const open = ease((time - WAIT * (1 - cover) - TRAIL * r) / (1 - WAIT - TRAIL));
  const angle = lean * spread(r) * open;
  return [-r * Math.sin(angle) - (u / COUNT - 0.5) * THICKNESS * (1 - open), r * Math.cos(angle)];
}

interface Strip {
  from: number;
  to: number;
  end: number;
  fill: string;
}

/**
 * Pages from the covers inwards, each cut into strips from its shaded side out.
 * Every strip reaches to the far edge of its page and a little under the next one,
 * so no gaps can show between them.
 */
const STRIPS_IN_ORDER: Strip[] = Array.from({ length: COUNT }, (_, i) => i)
  .sort((a, b) => Math.abs(b - (COUNT - 1) / 2) - Math.abs(a - (COUNT - 1) / 2))
  .flatMap((page) => {
    const right = page < (COUNT - 1) / 2;
    return Array.from({ length: STRIPS }, (_, i) => {
      const away = i / STRIPS;
      const shown = pageColour(page, right ? 1 - away - 0.5 / STRIPS : away + 0.5 / STRIPS);
      const inner = i === 0 && page !== (COUNT - 1) / 2 ? -0.25 : away;
      return { from: right ? page + 1 - inner : page + inner, to: right ? page : page + 1, end: page, fill: css(shown) };
    });
  });

function draw(context: CanvasRenderingContext2D, width: number, height: number, time: number): void {
  const size = width / 2;
  const at = (u: number, r: number): [number, number] => {
    const [x, y] = place(u, r, time);
    return [size + x * size, height - y * size];
  };
  context.globalCompositeOperation = "source-over";
  context.clearRect(0, 0, width, height);
  for (const { from, to, end, fill } of STRIPS_IN_ORDER) {
    const corner = Math.min(end + 1, Math.max(end, from));
    // The part tucked under the next page ends where that page does.
    const fromEnd = pageEnd((from + COUNT) % 1);
    const toEnd = pageEnd(to - end);
    context.beginPath();
    context.moveTo(...at(from, 0));
    for (let i = 1; i <= POINTS; i++) context.lineTo(...at(from, (fromEnd * i) / POINTS));
    if (corner !== from) context.lineTo(...at(corner, 1));
    for (let i = POINTS; i >= 0; i--) context.lineTo(...at(to, (toEnd * i) / POINTS));
    context.fillStyle = fill;
    context.fill();
  }
  // Shade only what has been drawn
  context.globalCompositeOperation = "source-atop";
  const spine = context.createRadialGradient(size, height, 0, size, height, size);
  for (const r of [0, 0.05, 0.1, 0.2, 0.35, 0.6]) spine.addColorStop(r, css(FOLD, spineShade(r)));
  context.fillStyle = spine;
  context.fillRect(0, 0, width, height);
  const right = context.createLinearGradient(size, 0, width, 0);
  right.addColorStop(0, "rgb(0 0 0 / 0)");
  right.addColorStop(1, `rgb(0 0 0 / ${RIGHT_SHADE / 2})`);
  context.fillStyle = right;
  context.fillRect(size, 0, size, height);
}

/** `onOpened` follows once the title and the light have finished too. */
export function OpeningBook({ opening, onOpened }: { opening: boolean; onOpened: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [phase, setPhase] = useState<"moving" | "fading" | "still">(opening ? "moving" : "still");
  const finished = useRef(onOpened);
  finished.current = onOpened;

  useEffect(() => {
    if (!opening) return setPhase((p) => (p === "moving" ? "fading" : p));
    const timer = setTimeout(() => finished.current(), ALL_MS);
    return () => clearTimeout(timer);
  }, [opening]);

  useEffect(() => {
    if (phase === "fading") {
      // The picture is in place underneath, so the drawing can fade away.
      const timer = setTimeout(() => setPhase("still"), 300);
      return () => clearTimeout(timer);
    }
    const element = canvas.current;
    if (!element) return;
    const context = element.getContext("2d");
    if (!context) return setPhase("still");
    const ratio = Math.min(devicePixelRatio, 3);
    const { clientWidth: width, clientHeight: height } = element;
    element.width = Math.round(width * ratio);
    element.height = Math.round(height * ratio);
    context.scale(ratio, ratio);
    let start = 0;
    let frame = requestAnimationFrame(function step(now) {
      start ||= now;
      const time = clamp((now - start) / PAGES_MS);
      draw(context, width, height, time);
      if (time < 1) frame = requestAnimationFrame(step);
      else setPhase("fading");
    });
    return () => cancelAnimationFrame(frame);
  }, [phase]);

  return (
    <div className={`book ${phase}`}>
      <img src={fan} alt="" width="900" height="450" />
      {phase !== "still" && <canvas ref={canvas} aria-hidden="true" />}
    </div>
  );
}
