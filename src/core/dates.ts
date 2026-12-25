/**
 * Entries are dated by calendar day ("2026-12-25"), not by instant, so an entry
 * never slides to another day when the phone changes time zone. Arithmetic runs
 * in UTC only to keep daylight saving out of it.
 */

export type ISODate = string;
export type PeriodKind = "day" | "week" | "month" | "year";

export interface CalendarSettings {
  /** 0 = Sunday, 1 = Monday, 6 = Saturday */
  weekStart: number;
  /** 1 = January. 4 gives an April to March financial year. */
  yearStartMonth: number;
}

/** Both ends are included. */
export interface Period {
  kind: PeriodKind;
  start: ISODate;
  end: ISODate;
}

const DAY_MS = 86_400_000;

function toUTC(iso: ISODate): Date {
  return new Date(`${iso}T00:00:00Z`);
}

function fromUTC(date: Date): ISODate {
  return date.toISOString().slice(0, 10);
}

function make(year: number, monthIndex: number, day: number): ISODate {
  return fromUTC(new Date(Date.UTC(year, monthIndex, day)));
}

export function isISODate(value: unknown): value is ISODate {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = toUTC(value);
  return !Number.isNaN(date.getTime()) && fromUTC(date) === value;
}

/** Today by the phone's own clock and time zone. */
export function today(now: Date = new Date()): ISODate {
  return make(now.getFullYear(), now.getMonth(), now.getDate());
}

export function addDays(iso: ISODate, days: number): ISODate {
  return fromUTC(new Date(toUTC(iso).getTime() + days * DAY_MS));
}

export function periodFor(kind: PeriodKind, date: ISODate, settings: CalendarSettings): Period {
  const d = toUTC(date);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  switch (kind) {
    case "day":
      return { kind, start: date, end: date };
    case "week": {
      const back = (d.getUTCDay() - settings.weekStart + 7) % 7;
      const start = addDays(date, -back);
      return { kind, start, end: addDays(start, 6) };
    }
    case "month":
      return { kind, start: make(year, month, 1), end: make(year, month + 1, 0) };
    case "year": {
      const first = settings.yearStartMonth - 1;
      const startYear = month >= first ? year : year - 1;
      return { kind, start: make(startYear, first, 1), end: make(startYear + 1, first, 0) };
    }
  }
}

export function shiftPeriod(period: Period, by: 1 | -1, settings: CalendarSettings): Period {
  const inside = by === 1 ? addDays(period.end, 1) : addDays(period.start, -1);
  return periodFor(period.kind, inside, settings);
}

export function formatDate(
  iso: ISODate,
  options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" },
  locale?: string,
): string {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(toUTC(iso));
}

export function periodLabel(period: Period, locale?: string): string {
  switch (period.kind) {
    case "day":
      return formatDate(
        period.start,
        { weekday: "short", day: "numeric", month: "short", year: "numeric" },
        locale,
      );
    case "week":
      return `${formatDate(period.start, { day: "numeric", month: "short" }, locale)} – ${formatDate(period.end, undefined, locale)}`;
    case "month":
      return formatDate(period.start, { month: "long", year: "numeric" }, locale);
    case "year":
      return period.start.endsWith("-01-01")
        ? period.start.slice(0, 4)
        : `${formatDate(period.start, { month: "short", year: "numeric" }, locale)} – ${formatDate(period.end, { month: "short", year: "numeric" }, locale)}`;
  }
}

export interface Slot {
  start: ISODate;
  end: ISODate;
  /** Short axis label */
  label: string;
  /** Full label for tooltips and tables */
  title: string;
}

/**
 * Splits a period into chart columns: days in a week, seven-day stretches in a
 * month (31 daily pairs of bars are too thin on a phone), months in a year.
 */
export function slotsFor(period: Period, locale?: string): Slot[] {
  const slots: Slot[] = [];
  const short: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
  let start = period.start;
  while (period.kind !== "day" && start <= period.end) {
    let end = start;
    let label: string;
    let title: string;
    if (period.kind === "year") {
      end = periodFor("month", start, { weekStart: 1, yearStartMonth: 1 }).end;
      label = formatDate(start, { month: "narrow" }, locale);
      title = formatDate(start, { month: "long", year: "numeric" }, locale);
    } else if (period.kind === "month") {
      end = addDays(start, 6) < period.end ? addDays(start, 6) : period.end;
      const days = [Number(start.slice(8)), Number(end.slice(8))];
      label = days[0] === days[1] ? `${days[0]}` : `${days[0]}–${days[1]}`;
      title = start === end
        ? formatDate(start, short, locale)
        : `${formatDate(start, short, locale)} – ${formatDate(end, short, locale)}`;
    } else {
      label = formatDate(start, { weekday: "short" }, locale);
      title = formatDate(start, { weekday: "short", ...short }, locale);
    }
    slots.push({ start, end, label, title });
    start = addDays(end, 1);
  }
  return slots;
}
