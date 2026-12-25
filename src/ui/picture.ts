import type { Book } from "../core/book";
import { periodLabel } from "../core/dates";
import { formatCompact, formatMoney } from "../core/money";
import { formatShare, type BalancePoint, type CategoryTotal, type Report, type SlotTotal } from "../core/reports";
import { niceTicks } from "../core/scale";
import fan from "./fan.png";
import { barPath, columnPath, linePath } from "./shapes";
import { locale } from "./store";

/** Always light, because it is read in an email or printed. */
const INK = "#14201b";
const MUTED = "#56645d";
const LINE = "#e3e8e3";
const BASE = "#8a978f";
const COLOURS = { income: "#0b7a5a", expense: "#ef7d4f", balance: "#14201b" };
const CLOTH = ["#0f523d", "#07291f"] as const;
const COVER = 250;
const DISPLAY = '"Besley", ui-serif, Georgia, serif';

const WIDTH = 1080;
const EDGE = 64;
const INNER = WIDTH - EDGE * 2;
const PLOT = 300;
const MAX_CATEGORIES = 8;
const FONT = '-apple-system, system-ui, "Segoe UI", sans-serif';

/** Draws the report's figures and charts as one picture that any email app can show. */
export async function reportPicture(
  book: Book,
  report: Report,
  bars: { title: string; slots: SlotTotal[] },
  points: BalancePoint[],
): Promise<File> {
  const { currency, name } = book.settings;
  const money = (minor: number) => formatMoney(minor, currency, locale);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const sun = new Image();
  sun.src = fan;
  await Promise.all([sun.decode(), document.fonts.load(`600 60px ${DISPLAY}`)]);

  /** Runs once to measure the height, then again to draw. */
  function layout(): number {
    let y = EDGE;
    const text = (value: string, x: number, at: number, size: number, options: { weight?: number; font?: string; colour?: string; align?: CanvasTextAlign; max?: number } = {}) => {
      ctx.font = `${options.weight ?? 400} ${size}px ${options.font ?? FONT}`;
      ctx.fillStyle = options.colour ?? INK;
      ctx.textAlign = options.align ?? "left";
      let shown = value;
      while (options.max && shown.length > 1 && ctx.measureText(shown).width > options.max) {
        shown = `${shown.replace(/…$/, "").slice(0, -1)}…`;
      }
      ctx.fillText(shown, x, at);
    };
    const rule = (at: number, colour = LINE, from = EDGE, width = 2) => {
      ctx.fillStyle = colour;
      ctx.fillRect(from, at, WIDTH - EDGE - from, width);
    };
    const heading = (value: string) => {
      y += 76;
      text(value, EDGE, y, 34, { weight: 650 });
      y += 20;
    };

    const cloth = ctx.createLinearGradient(0, 0, WIDTH * 0.2, COVER);
    cloth.addColorStop(0, CLOTH[0]);
    cloth.addColorStop(1, CLOTH[1]);
    ctx.fillStyle = cloth;
    ctx.fillRect(0, 0, WIDTH, COVER);
    ctx.drawImage(sun, 0, 0, sun.width, sun.height * 0.84, WIDTH - 420, COVER - 168, 400, 168);
    text(periodLabel(report.period, locale), EDGE, 122, 60, { weight: 600, font: DISPLAY, colour: "#fff4e4", max: INNER - 370 });
    text(`${name}'s daybook`, EDGE, 176, 30, { colour: "#b9d3c6", max: INNER - 370 });
    y = COVER + 14;
    const figures: [string, string][] = [
      ["Opening balance", money(report.opening)],
      ["Income", money(report.income)],
      ["Expenses", money(-report.expense)],
      ["Closing balance", money(report.closing)],
    ];
    figures.forEach(([label, value], i) => {
      const last = i === figures.length - 1;
      rule(y, last ? INK : LINE);
      text(label, EDGE, (y += 46), 30, { weight: last ? 650 : 400 });
      text(value, WIDTH - EDGE, y, 30, { weight: last ? 650 : 400, align: "right" });
      y += 20;
    });
    // The double rule that closes off a total
    ctx.font = `650 30px ${FONT}`;
    const total = WIDTH - EDGE - ctx.measureText(figures.at(-1)![1]).width;
    rule(y - 8, INK, total);
    rule(y - 2, INK, total);

    const plot = (ticks: number[], bands: number, axis: { at: number; text: string }[]) => {
      const labels = ticks.map((t) => formatCompact(t, currency, locale));
      ctx.font = `400 24px ${FONT}`;
      const left = EDGE + Math.max(...labels.map((l) => ctx.measureText(l).width)) + 18;
      const top = y + 24;
      const low = ticks[0]!;
      const high = ticks.at(-1)!;
      const band = (WIDTH - EDGE - left) / bands;
      const yOf = (value: number) => top + PLOT * (1 - (value - low) / (high - low));
      ticks.forEach((t, i) => {
        rule(yOf(t) - 1, t === 0 ? BASE : LINE, left);
        text(labels[i]!, left - 18, yOf(t) + 8, 24, { colour: MUTED, align: "right" });
      });
      for (const a of axis) text(a.text, left + band * a.at, top + PLOT + 38, 24, { colour: MUTED, align: "center" });
      y = top + PLOT + 44;
      return { x: (i: number) => left + band * (i + 0.5), yOf, band };
    };

    const highest = Math.max(...bars.slots.flatMap((s) => [s.income, s.expense]));
    if (highest > 0) {
      heading(bars.title);
      let x = EDGE;
      for (const [key, label] of [["income", "Income"], ["expense", "Expenses"]] as const) {
        ctx.fillStyle = COLOURS[key];
        ctx.fillRect(x, y + 14, 20, 20);
        text(label, x + 30, y + 33, 26, { colour: MUTED });
        x += 30 + ctx.measureText(label).width + 36;
      }
      y += 52;
      const p = plot(niceTicks(0, highest), bars.slots.length, bars.slots.map((s, i) => ({ at: i + 0.5, text: s.label })));
      const bar = Math.min(48, (p.band * 0.7 - 4) / 2);
      bars.slots.forEach((s, i) => {
        for (const [key, at] of [["income", p.x(i) - bar - 2], ["expense", p.x(i) + 2]] as const) {
          if (!s[key]) continue;
          ctx.fillStyle = COLOURS[key];
          ctx.fill(new Path2D(columnPath(at, p.yOf(s[key]), bar, p.yOf(0) - p.yOf(s[key]), 8)));
        }
      });
    }

    if (points.length > 1) {
      heading("Balance");
      const values = points.map((v) => v.balance);
      const dayOf = (date: string) => Math.round((Date.parse(date) - Date.parse(report.period.start)) / 86_400_000);
      const p = plot(
        niceTicks(Math.min(...values), Math.max(...values)),
        dayOf(report.period.end) + 1,
        report.slots.map((s) => ({ at: (dayOf(s.start) + dayOf(s.end) + 1) / 2, text: s.label })),
      );
      ctx.strokeStyle = ctx.fillStyle = COLOURS.balance;
      ctx.lineWidth = 4;
      ctx.lineJoin = ctx.lineCap = "round";
      ctx.stroke(new Path2D(linePath(values.map((v, i) => [p.x(i), p.yOf(v)]))));
      ctx.beginPath();
      ctx.arc(p.x(values.length - 1), p.yOf(values.at(-1)!), 9, 0, Math.PI * 2);
      ctx.fill();
    }

    const categories = (title: string, items: CategoryTotal[], colour: string) => {
      if (!items.length) return;
      heading(title);
      const rows = items.slice(0, MAX_CATEGORIES);
      const rest = items.slice(MAX_CATEGORIES);
      if (rest.length) {
        const add = (key: "amount" | "share") => rest.reduce((t, c) => t + c[key], 0);
        rows.push({ id: "rest", name: `${rest.length} more`, amount: add("amount"), share: add("share") });
      }
      const largest = Math.max(...rows.map((c) => c.amount));
      for (const c of rows) {
        y += 40;
        const value = `${money(c.amount)}  ${formatShare(c.share)}`;
        text(value, WIDTH - EDGE, y, 28, { align: "right" });
        text(c.name, EDGE, y, 28, { max: INNER - ctx.measureText(value).width - 30 });
        ctx.fillStyle = colour;
        ctx.fill(new Path2D(barPath(EDGE, y + 14, Math.max(8, (INNER * c.amount) / largest), 12)));
        y += 36;
      }
    };
    categories("Where it went", report.expenses, COLOURS.expense);
    categories("Where it came from", report.incomes, COLOURS.income);
    return y + EDGE;
  }

  canvas.width = WIDTH;
  canvas.height = Math.ceil(layout());
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  layout();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("The chart picture could not be made");
  return new File([blob], `daybook-charts-${report.period.kind}-${report.period.start}.png`, { type: "image/png" });
}
