import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { formatDate, type Period } from "../core/dates";
import { currencyDecimals, formatCompact, formatMoney } from "../core/money";
import type { BalancePoint, SlotTotal } from "../core/reports";
import { niceTicks } from "../core/scale";
import { columnPath, linePath } from "./shapes";
import { locale } from "./store";

const HEIGHT = 168;
const TOP = 16;
const AXIS = 22;
const NAMES = { income: "Income", expense: "Expenses", balance: "Balance" } as const;
type Series = keyof typeof NAMES;

interface PlotProps {
  label: string;
  currency: string;
  series: Series[];
  ticks: number[];
  /** Equal bands across the plot, and how many of them hold data */
  bands: number;
  filled: number;
  /** Axis labels, each centred at a position counted in bands */
  axis: { at: number; text: string }[];
  /** What the tooltip says about one band */
  read: (index: number) => { title: string; values: number[] };
  /** Same figures for the table: one row per label is enough */
  rows: { title: string; values: number[] }[];
  draw: (at: { x: (index: number) => number; y: (value: number) => number; band: number; active: number | null }) => ReactNode;
}

/** Axes, tooltip, keyboard reading and table shared by every chart. */
function Plot({ label, currency, series, ticks, bands, filled, axis, read, rows, draw }: PlotProps) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const money = (minor: number) => formatMoney(minor, currency, locale);
  const labels = ticks.map((t) => formatCompact(t, currency, locale));
  const left = Math.max(...labels.map((l) => l.length)) * 7 + 8;
  const low = ticks[0]!;
  const high = ticks.at(-1)!;
  const band = Math.max(0, width - left) / bands;
  const x = (index: number) => left + band * (index + 0.5);
  const y = (value: number) => TOP + (HEIGHT - TOP - AXIS) * (1 - (value - low) / (high - low));
  const clamp = (index: number) => Math.max(0, Math.min(filled - 1, index));
  const pick = (clientX: number) =>
    setActive(clamp(Math.floor((clientX - box.current!.getBoundingClientRect().left - left) / band)));
  const shown = active === null ? null : read(active);

  return (
    <figure className="chart">
      {series.length > 1 && (
        <figcaption className="legend">
          {series.map((s) => <span key={s}><i className={s} />{NAMES[s]}</span>)}
        </figcaption>
      )}
      <div
        ref={box} className="plot" tabIndex={0} role="group" aria-label={`${label}. Use the arrow keys to read the values.`}
        onPointerMove={(e) => pick(e.clientX)} onPointerDown={(e) => pick(e.clientX)}
        onPointerLeave={(e) => e.pointerType === "mouse" && setActive(null)}
        onFocus={() => setActive((a) => a ?? filled - 1)} onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
          if (!step) return;
          e.preventDefault();
          setActive((a) => clamp((a ?? filled) + step));
        }}
      >
        {width > 0 && (
          <svg width={width} height={HEIGHT} aria-hidden="true">
            {ticks.map((t, i) => (
              <g key={t}>
                <line className={t === 0 || (i === 0 && low > 0) ? "base" : "grid"} x1={left} x2={width} y1={y(t)} y2={y(t)} />
                <text x={left - 8} y={y(t) + 4} textAnchor="end">{labels[i]}</text>
              </g>
            ))}
            {axis.map((a) => (
              <text key={a.at} x={left + band * a.at} y={HEIGHT - 5} textAnchor="middle">{a.text}</text>
            ))}
            {draw({ x, y, band, active })}
          </svg>
        )}
        {shown && (
          <div className="tip" role="status" style={{ left: Math.max(84, Math.min(width - 84, x(active!))) }}>
            <span>{shown.title}</span>
            {series.map((s, i) => (
              <span key={s} className="tip-row"><i className={s} /><strong>{money(shown.values[i]!)}</strong> {NAMES[s]}</span>
            ))}
          </div>
        )}
      </div>
      <details>
        <summary>Show as a table</summary>
        <table>
          <thead><tr><th scope="col">Dates</th>{series.map((s) => <th key={s} scope="col">{NAMES[s]}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.title}><th scope="row">{r.title}</th>{r.values.map((v, i) => <td key={series[i]}>{money(v)}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/** Columns side by side. With one series, the tallest column carries its value. */
export function BarChart({ label, slots, currency, series }: {
  label: string;
  slots: SlotTotal[];
  currency: string;
  series: ("income" | "expense")[];
}) {
  const max = Math.max(...slots.flatMap((s) => series.map((k) => s[k])));
  const unit = 10 ** currencyDecimals(currency);
  // From a hundred up, the label drops the small change. The tooltip and the table keep it.
  const shownMax = max >= 100 * unit ? Math.round(max / unit) * unit : max;
  const read = (s: SlotTotal) => ({ title: s.title, values: series.map((k) => s[k]) });
  const peak = series.length === 1 ? slots.findIndex((s) => s[series[0]!] === max) : -1;
  return (
    <Plot
      label={label} currency={currency} series={series} ticks={niceTicks(0, max)} bands={slots.length} filled={slots.length}
      axis={slots.map((s, i) => ({ at: i + 0.5, text: s.label }))} read={(i) => read(slots[i]!)} rows={slots.map(read)}
      draw={({ x, y, band, active }) => {
        const gap = 2;
        const bar = Math.max(2, Math.min(24, (band * 0.7 - gap * (series.length - 1)) / series.length));
        const start = -(bar * series.length + gap * (series.length - 1)) / 2;
        return slots.map((s, i) => (
          <g key={s.start} className={active === null || active === i ? undefined : "dim"}>
            {series.map((k, n) => s[k] > 0 && (
              <path key={k} className={k} d={columnPath(x(i) + start + n * (bar + gap), y(s[k]), bar, y(0) - y(s[k]))} />
            ))}
            {i === peak && active === null && (
              <text className="value" x={x(i)} y={y(max) - 5} textAnchor="middle">{formatCompact(shownMax, currency, locale)}</text>
            )}
          </g>
        ));
      }}
    />
  );
}

/** How the total balance moved, day by day. */
export function BalanceChart({ points, slots, period, currency }: {
  points: BalancePoint[];
  slots: SlotTotal[];
  period: Period;
  currency: string;
}) {
  const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
  const values = points.map((p) => p.balance);
  return (
    <Plot
      label="Balance chart" currency={currency} series={["balance"]}
      ticks={niceTicks(Math.min(...values), Math.max(...values))}
      bands={days(period.start, period.end) + 1} filled={points.length}
      axis={slots.map((s) => ({ at: (days(period.start, s.start) + days(period.start, s.end) + 1) / 2, text: s.label }))}
      read={(i) => ({ title: formatDate(points[i]!.date, undefined, locale), values: [points[i]!.balance] })}
      rows={slots.flatMap((s) => {
        const last = points.findLast((p) => p.date >= s.start && p.date <= s.end);
        return last ? [{ title: formatDate(last.date, undefined, locale), values: [last.balance] }] : [];
      })}
      draw={({ x, y, active }) => {
        const dot = active ?? points.length - 1;
        const line = linePath(values.map((v, i) => [x(i), y(v)]));
        return (
          <>
            {active !== null && <line className="cross" x1={x(dot)} x2={x(dot)} y1={TOP} y2={HEIGHT - AXIS} />}
            <path className="area" d={`${line}V${HEIGHT - AXIS}H${x(0)}z`} />
            <path className="balance" d={line} />
            <circle className="balance" cx={x(dot)} cy={y(values[dot]!)} r="5" />
          </>
        );
      }}
    />
  );
}
