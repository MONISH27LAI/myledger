/**
 * The open book in the icon: pages fanned out from a spine, like a rising sun.
 * scripts/make-icons.mjs draws the still pictures from this, and OpeningBook.tsx
 * the moving one, so the animation ends exactly on the picture.
 */

export type Colour = number[];

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const toScreen = (v: number) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
/** Colours are mixed in linear light, so gradients stay clean. */
export const colour = (hex: string): Colour => [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255));
export const mix = (a: Colour, b: Colour, t: number): Colour => a.map((v, i) => v + (b[i]! - v) * t);
export const css = (c: Colour, alpha = 1) => `rgb(${c.map(toScreen).join(" ")} / ${alpha})`;
export const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** From the page in the middle to the ones lying flat */
const PAGES = ["#fff4e4", "#ffe0bf", "#fdbf92", "#f69a68", "#ea7644", "#d2562c"].map(colour);
export const FOLD = colour("#6d2410");
const EDGE = colour("#ffe9d2");

export const COUNT = 11;
export const PAGE_ANGLE = Math.PI / COUNT;
const MIDDLE = (COUNT - 1) / 2;

/** Pages leave the spine upright and bend outwards. `r` runs from 0 at the spine to 1. */
export const spread = (r: number) => 1 - 0.62 * (1 - r) ** 1.6;

/** Straight page ends give the outline its facets. `across` runs from 0 to 1 over one page. */
export const pageEnd = (across: number) => Math.cos(PAGE_ANGLE / 2) / Math.cos((across - 0.5) * PAGE_ANGLE);

export function pageColour(index: number, across: number): Colour {
  const step = (Math.abs(index - MIDDLE) / MIDDLE) * (PAGES.length - 1);
  const low = Math.min(PAGES.length - 2, Math.floor(step));
  const c = mix(PAGES[low]!, PAGES[low + 1]!, step - low);
  if (index === MIDDLE) return c;
  // Each page lies under its neighbour nearer the middle, which shades it.
  const away = index < MIDDLE ? 1 - across : across;
  return mix(mix(c, FOLD, 0.42 * Math.exp(-away * 4.5)), EDGE, 0.3 * clamp((away - 0.72) / 0.28) ** 2);
}

/** How dark the pages are where they meet the spine */
export const spineShade = (r: number) => 0.5 * Math.exp(-r * 9);
export const RIGHT_SHADE = 0.12;
