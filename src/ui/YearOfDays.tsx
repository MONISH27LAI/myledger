import { memo, useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { guessCurrency } from "../core/money";
import { clamp } from "./bookShape";
import { wantsMotion } from "./platform";
import { locale } from "./store";

const YEAR = 365;
const FILL_MS = 2200;

const currency = guessCurrency(locale);
/** One step of the slider, in currencies where a single unit buys next to nothing. Elsewhere it is 1. */
const STEPS: Record<string, number> = {
  INR: 10, NPR: 10, BTN: 10, PKR: 20, BDT: 10, LKR: 50, MMK: 500, THB: 10, PHP: 10, VND: 5000, IDR: 5000, JPY: 100, KRW: 1000,
  TWD: 20, HKD: 5, CNY: 5, HUF: 200, CZK: 10, SEK: 5, NOK: 5, DKK: 5, TRY: 20, EGP: 10, ZAR: 10, NGN: 200, KES: 20, GHS: 5,
  MXN: 10, ARS: 500, CLP: 500, COP: 2000,
};
const STEP = STEPS[currency] ?? 1;
/** How many steps the slider has */
const MOST = 20;
const money = new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 });

/** Each square takes its colour from its place in the year. */
const PLACES = Array.from({ length: YEAR }, (_, i) => ({ "--p": `${((i / (YEAR - 1)) * 100).toFixed(1)}%` }) as CSSProperties);

const Squares = memo(function Squares({ until }: { until: number }) {
  return PLACES.map((style, i) => <i key={i} data-day={i + 1} className={i < until ? "on" : undefined} style={style} />);
});

/** A year of days, starting today, that fills up with what a little spending every day comes to. */
export function YearOfDays({ opening }: { opening: boolean }) {
  const grid = useRef<HTMLDivElement>(null);
  const [today] = useState(() => new Date());
  const [amount, setAmount] = useState(5 * STEP);
  const [filled, setFilled] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);

  // Once the book is open, the days light up one after another.
  useEffect(() => {
    if (opening) return;
    if (!wantsMotion() || !grid.current?.clientWidth) return setFilled(YEAR);
    let start = 0;
    let frame = requestAnimationFrame(function step(now) {
      start ||= now;
      const time = clamp((now - start) / FILL_MS);
      setFilled(Math.round(YEAR * (1 - (1 - time) ** 2.4)));
      if (time < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [opening]);

  const dayOf = (n: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + n - 1);
  const pick = (e: PointerEvent) => {
    const day = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.dataset.day;
    if (day) setPicked(Number(day));
  };
  const until = picked ?? filled;
  const year = money.format(amount * YEAR);
  const months = Array.from({ length: YEAR - 14 }, (_, i) => dayOf(i + 1)).flatMap((date, i) =>
    date.getDate() === 1 ? [{ name: date.toLocaleDateString(locale, { month: "short" }), column: Math.floor(i / 7) + 1 }] : []);

  return (
    <section className="habit" style={{ "--length": year.length } as CSSProperties}>
      <div>
        <h2>A little every day adds up</h2>
        <div
          ref={grid} className="days" role="img" aria-label={`A year of ${YEAR} squares, one for each day from today`}
          onPointerMove={pick} onPointerDown={pick} onPointerLeave={(e) => e.pointerType === "mouse" && setPicked(null)}
        >
          <Squares until={until} />
        </div>
        <div className="months" aria-hidden="true">
          {months.map(({ name, column }) => <span key={column} style={{ gridColumn: `${column} / span 4` }}>{name}</span>)}
        </div>
        <p>Each square is a day, starting today. Point at one to see the total by then.</p>
      </div>
      <div className="come-to">
        <p>
          {money.format(amount)} a day, by {dayOf(Math.max(until, 1)).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" })}
        </p>
        <p className="sum"><span className="total">{money.format(amount * until)}</span></p>
        <label>
          Change the amount
          <input
            type="range" min={STEP} max={MOST * STEP} step={STEP} value={amount}
            style={{ "--at": (amount / STEP - 1) / (MOST - 1) } as CSSProperties}
            aria-valuetext={`${money.format(amount)} a day comes to ${year} in a year`}
            onChange={(e) => setAmount(Number(e.target.value))}
          />
        </label>
      </div>
    </section>
  );
}
