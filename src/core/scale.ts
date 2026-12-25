/**
 * Axis steps that are easy to read: 1, 2, 2.5 or 5 times a power of ten, in whole
 * minor units, starting at or below the smallest value and ending at or above the largest.
 */
export function niceTicks(min: number, max: number): number[] {
  const rough = (max - min || Math.abs(max) || 3) / 3;
  const power = 10 ** Math.max(0, Math.floor(Math.log10(rough)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough && Number.isInteger(s))!;
  const first = Math.floor(min / step) * step;
  const ticks = [first, first + step];
  while (ticks.at(-1)! < max) ticks.push(ticks.at(-1)! + step);
  return ticks;
}
