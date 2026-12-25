import { describe, expect, it } from "vitest";
import { addDays, isISODate, periodFor, periodLabel, shiftPeriod, slotsFor, today } from "../src/core/dates";
import { currencyDecimals, formatMoney, guessCurrency, parseAmount, toPlainDecimal } from "../src/core/money";

const plain = { weekStart: 1, yearStartMonth: 1 };

describe("reading typed amounts", () => {
  it.each([
    ["120", "INR", 12000],
    ["120.5", "INR", 12050],
    ["0.07", "INR", 7],
    [".5", "INR", 50],
    ["1,234.50", "INR", 123450],
    ["12,34,567.89", "INR", 123456789],
    ["1,234,567", "USD", 123456700],
    ["1,234", "INR", 123400],
    ["1.234,50", "EUR", 123450],
    ["12,5", "EUR", 1250],
    [" 1 250 ", "INR", 125000],
    ["500", "JPY", 500],
    ["1.250", "KWD", 1250],
  ])("reads %s %s", (text, currency, minor) => {
    expect(parseAmount(text, currency, "en-IN")).toBe(minor);
  });

  it.each(["", ".", "abc", "-5", "1.234", "1.2.3,4,5", "12.345", "1,23", "5e3", "99999999999999999"])(
    "refuses %j instead of guessing",
    (text) => {
      const result = parseAmount(text, "INR", "en-IN");
      // "1,23" is a clear decimal comma, everything else is unclear
      expect(result).toBe(text === "1,23" ? 123 : null);
    },
  );

  it("follows a decimal-comma locale", () => {
    expect(parseAmount("1.234", "EUR", "de-DE")).toBe(123400);
    expect(parseAmount("1,234", "EUR", "de-DE")).toBeNull();
  });

  it("refuses decimals in a currency without them", () => {
    expect(parseAmount("5.5", "JPY", "en-US")).toBeNull();
  });

  it("round-trips through the edit form", () => {
    for (const currency of ["INR", "JPY", "KWD"]) {
      for (const minor of [1, 7, 10, 99, 100, 12345, 123400, 99999999]) {
        expect(parseAmount(toPlainDecimal(minor, currency), currency, "en-US")).toBe(minor);
      }
    }
  });
});

describe("currencies", () => {
  it("knows decimals and formats Indian grouping", () => {
    expect([currencyDecimals("INR"), currencyDecimals("JPY"), currencyDecimals("KWD")]).toEqual([2, 0, 3]);
    expect(formatMoney(12345678, "INR", "en-IN")).toBe("₹1,23,456.78");
  });
  it("starts from the phone's region", () => {
    expect(guessCurrency("en-IN")).toBe("INR");
    expect(guessCurrency("zh-Hant-HK")).toBe("HKD");
    expect(guessCurrency("en")).toBe("USD");
  });
});

describe("calendar", () => {
  it("rejects impossible dates", () => {
    expect(isISODate("2026-02-29")).toBe(false);
    expect(isISODate("2028-02-29")).toBe(true);
    expect(isISODate("2026-13-01")).toBe(false);
  });
  it("uses the phone's own day, even late at night", () => {
    expect(today(new Date(2026, 11, 31, 23, 59))).toBe("2026-12-31");
  });
  it("finds weeks for each week start", () => {
    const week = (weekStart: number) => periodFor("week", "2026-12-25", { ...plain, weekStart });
    expect(week(1)).toMatchObject({ start: "2026-12-21", end: "2026-12-27" });
    expect(week(0)).toMatchObject({ start: "2026-12-20", end: "2026-12-26" });
    expect(week(6)).toMatchObject({ start: "2026-12-19", end: "2026-12-25" });
  });
  it("handles month ends and leap years", () => {
    expect(periodFor("month", "2028-02-10", plain)).toMatchObject({ start: "2028-02-01", end: "2028-02-29" });
  });
  it("handles an April to March year on both sides of April", () => {
    const fy = { ...plain, yearStartMonth: 4 };
    expect(periodFor("year", "2026-03-31", fy)).toMatchObject({ start: "2025-04-01", end: "2026-03-31" });
    expect(periodFor("year", "2026-04-01", fy)).toMatchObject({ start: "2026-04-01", end: "2027-03-31" });
    expect(periodLabel(periodFor("year", "2026-04-01", fy), "en-GB")).toBe("Apr 2026 – Mar 2027");
  });
  it("moves back and forth without gaps or overlaps", () => {
    for (const kind of ["day", "week", "month", "year"] as const) {
      let period = periodFor(kind, "2026-01-31", plain);
      for (let i = 0; i < 30; i++) {
        const next = shiftPeriod(period, 1, plain);
        expect(next.start).toBe(addDays(period.end, 1));
        expect(shiftPeriod(next, -1, plain)).toEqual(period);
        period = next;
      }
    }
  });
  it("covers a period exactly with chart columns", () => {
    expect(slotsFor(periodFor("week", "2026-12-25", plain))).toHaveLength(7);
    expect(slotsFor(periodFor("month", "2026-02-01", plain))).toHaveLength(4);
    const december = slotsFor(periodFor("month", "2026-12-25", plain));
    expect(december.map((s) => s.label)).toEqual(["1–7", "8–14", "15–21", "22–28", "29–31"]);
    expect(december[4]!.end).toBe("2026-12-31");
    const year = slotsFor(periodFor("year", "2026-12-25", { ...plain, yearStartMonth: 4 }));
    expect(year).toHaveLength(12);
    expect([year[0]!.start, year[11]!.end]).toEqual(["2026-04-01", "2027-03-31"]);
  });
});
