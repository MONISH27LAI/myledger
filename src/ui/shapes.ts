/** Shapes as SVG path text, used both on screen and in the emailed picture. */

/** A column with a rounded top, square where it meets the baseline. */
export function columnPath(x: number, y: number, width: number, height: number, radius = 4): string {
  const r = Math.min(radius, width / 2, height);
  return `M${x} ${y + height}V${y + r}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}V${y + height}z`;
}

/** A sideways bar with a rounded end, square where it starts. */
export function barPath(x: number, y: number, width: number, height: number, radius = 4): string {
  const r = Math.min(radius, height / 2, width);
  return `M${x} ${y}h${width - r}q${r} 0 ${r} ${r}v${height - 2 * r}q0 ${r} ${-r} ${r}h${r - width}z`;
}

export function linePath(points: [number, number][]): string {
  return points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("");
}
