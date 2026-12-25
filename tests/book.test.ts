import { describe, expect, it } from "vitest";
import {
  balancesAt, createBook, deleteEntry, isEmail, markBackedUp, paidThrough, readBook, removeAccount, removeCategory,
  saveAccount, saveCategory, saveEntry, saveSettings, sum, type Book, type EntryDraft,
} from "../src/core/book";
import { addDays, periodFor, type PeriodKind } from "../src/core/dates";
import { entriesToCsv, mailtoUrl, reportEmail } from "../src/core/export";
import { balanceByDay, buildReport, formatShare, weekUpTo } from "../src/core/reports";
import { niceTicks } from "../src/core/scale";

const fresh = () => createBook({ name: "Asha", email: "asha@example.com", currency: "INR" });

function draft(book: Book, change: Partial<EntryDraft> = {}): EntryDraft {
  const type = change.type ?? "expense";
  return {
    type,
    date: "2026-12-25",
    amount: 10000,
    accountId: book.accounts[0]!.id,
    ...(type === "transfer"
      ? { toAccountId: book.accounts[1]!.id }
      : { categoryId: book.categories.find((c) => c.kind === type)!.id }),
    payee: "",
    note: "",
    ...change,
  };
}

/** Repeatable pseudo-random entries over about three years */
function busyBook(count: number): Book {
  let book = fresh();
  book = saveAccount(book, { name: "Card", kind: "card", opening: -250000 });
  book = saveAccount(book, { ...book.accounts[1]!, opening: 5000000 }, book.accounts[1]!.id);
  let seed = 42;
  const next = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let i = 0; i < count; i++) {
    const type = (["expense", "expense", "income", "transfer"] as const)[next(4)]!;
    const options = book.categories.filter((c) => c.kind === type);
    const from = next(3);
    book = saveEntry(book, draft(book, {
      type,
      date: addDays("2024-06-01", next(1000)),
      amount: 1 + next(900000),
      accountId: book.accounts[from]!.id,
      ...(type === "transfer"
        ? { toAccountId: book.accounts[(from + 1) % 3]!.id }
        : { categoryId: options[next(options.length)]!.id }),
    }));
  }
  return book;
}

describe("entries", () => {
  it("moves balances the right way", () => {
    let book = fresh();
    book = saveEntry(book, draft(book, { type: "income", amount: 50000 }));
    book = saveEntry(book, draft(book, { amount: 12000 }));
    book = saveEntry(book, draft(book, { type: "transfer", amount: 8000 }));
    const balances = balancesAt(book, "2026-12-25");
    expect(book.accounts.map((a) => balances.get(a.id))).toEqual([30000, 8000]);
    expect(sum(balancesAt(book, "2026-12-24").values())).toBe(0);
  });

  it("refuses entries that do not add up", () => {
    const book = fresh();
    const bad: Partial<EntryDraft>[] = [
      { amount: 0 }, { amount: -5 }, { amount: 1.5 }, { amount: NaN }, { date: "2026-02-30" },
      { accountId: "nope" }, { categoryId: undefined },
      { categoryId: book.categories.find((c) => c.kind === "income")!.id },
      { type: "transfer", toAccountId: book.accounts[0]!.id }, { note: "x".repeat(1001) },
    ];
    for (const change of bad) expect(() => saveEntry(book, draft(book, change))).toThrow();
  });

  it("takes UPI and internet banking payments out of the bank account", () => {
    let book = fresh();
    const [cash, bank] = book.accounts;
    book = saveEntry(book, draft(book, { accountId: bank!.id, method: "upi", amount: 25000 }));
    book = saveEntry(book, draft(book, { accountId: bank!.id, method: "netbanking", amount: 5000 }));
    book = saveEntry(book, draft(book, { type: "income", accountId: bank!.id, method: "upi", amount: 1000 }));
    expect(balancesAt(book, "2026-12-31").get(bank!.id)).toBe(-29000);
    expect(balancesAt(book, "2026-12-31").get(cash!.id)).toBe(0);
    expect(book.entries.map((e) => paidThrough(e, "Bank"))).toEqual(["UPI (Bank)", "Internet banking (Bank)", "UPI (Bank)"]);
    expect(readBook(JSON.parse(JSON.stringify(book))).entries).toEqual(book.entries);
    expect(() => saveEntry(book, draft(book, { method: "toString" as "upi" }))).toThrow("how it was paid");

    const report = buildReport(book, periodFor("day", "2026-12-25", book.settings));
    expect(entriesToCsv(book, book.entries).split("\r\n")[1]).toContain(",Bank,,UPI,,250");
    expect(reportEmail(book, report, 100000).body).toContain("UPI (Bank)");

    const id = book.entries[0]!.id;
    const cashAgain = saveEntry(book, draft(book, { accountId: cash!.id }), id).entries[0]!;
    expect(cashAgain).not.toHaveProperty("method");
    const moved = saveEntry(book, draft(book, { type: "transfer", method: "upi" }), id).entries[0]!;
    expect(moved).not.toHaveProperty("method");
  });

  it("edits in place and drops fields of the old type", () => {
    let book = fresh();
    book = saveEntry(book, draft(book));
    const { id, createdAt } = book.entries[0]!;
    book = saveEntry(book, draft(book, { type: "transfer", categoryId: "left over" }), id);
    expect(book.entries).toHaveLength(1);
    expect(book.entries[0]).toMatchObject({ id, createdAt, type: "transfer" });
    expect(book.entries[0]).not.toHaveProperty("categoryId");
    expect(deleteEntry(book, id).entries).toHaveLength(0);
  });
});

describe("accounts and categories", () => {
  it("hides used ones so past reports do not change, and deletes unused ones", () => {
    let book = fresh();
    book = saveEntry(book, draft(book));
    const [cash, bank] = book.accounts;
    expect(removeAccount(book, cash!.id).accounts[0]).toMatchObject({ archived: true });
    expect(removeAccount(book, bank!.id).accounts).toHaveLength(1);
    expect(() => removeAccount(removeAccount(book, bank!.id), cash!.id)).toThrow("at least one");
    const used = book.entries[0]!.categoryId!;
    expect(removeCategory(book, used).categories.find((c) => c.id === used)).toMatchObject({ archived: true });
  });
  it("gives an older book the newer categories once, before Other", () => {
    const { categorySet: _set, ...now } = fresh();
    const names = (book: Book, kind: string) => book.categories.filter((c) => c.kind === kind).map((c) => c.name);
    const older = {
      ...now,
      // Made before the newer ones existed, with one deleted, one renamed and one added by hand
      categories: now.categories
        .filter((c) => ["Groceries", "Transport", "Other expense", "Salary"].includes(c.name))
        .map((c) => (c.name === "Transport" ? { ...c, name: "Bus" } : c))
        .concat({ id: "own", name: "fuel", kind: "expense" }),
    };
    const updated = readBook(older);
    expect(names(updated, "expense")).toEqual([
      "Groceries", "Bus", "Travel", "Mobile & internet", "Subscriptions", "Clothing", "Personal care",
      "Family & children", "Insurance", "Loan repayments", "Repairs", "Taxes & fees", "Other expense", "fuel",
    ]);
    expect(names(updated, "income")).toEqual(["Salary", "Bonus", "Freelance", "Rent received", "Refunds", "Pension"]);
    expect(updated.changesSinceBackup).toBe(0);

    const travel = updated.categories.find((c) => c.name === "Travel")!.id;
    expect(names(readBook(removeCategory(updated, travel)), "expense")).not.toContain("Travel");
  });

  it("refuses blank and repeated names", () => {
    const book = fresh();
    expect(() => saveAccount(book, { name: " cash ", kind: "cash", opening: 0 })).toThrow("already have");
    expect(() => saveCategory(book, { name: " ", kind: "expense" })).toThrow("Enter a name");
  });
});

describe("reports", () => {
  const book = busyBook(600);
  it.each(["day", "week", "month", "year"] as PeriodKind[])("%s totals always reconcile", (kind) => {
    for (let date = "2024-06-01"; date < "2027-03-01"; date = addDays(date, 17)) {
      const r = buildReport(book, periodFor(kind, date, { weekStart: 1, yearStartMonth: 4 }));
      expect(r.opening + r.income - r.expense).toBe(r.closing);
      expect(sum(r.expenses.map((c) => c.amount))).toBe(r.expense);
      expect(sum(r.incomes.map((c) => c.amount))).toBe(r.income);
      expect(sum(r.accounts.map((a) => a.closing))).toBe(r.closing);
      for (const a of r.accounts) expect(a.opening + a.moneyIn - a.moneyOut).toBe(a.closing);
      if (kind !== "day") {
        expect(sum(r.slots.map((s) => s.income))).toBe(r.income);
        expect(sum(r.slots.map((s) => s.expense))).toBe(r.expense);
      }
    }
  });
  it("carries the closing balance into the next period", () => {
    const settings = { weekStart: 1, yearStartMonth: 1 };
    const nov = buildReport(book, periodFor("month", "2025-11-10", settings));
    const dec = buildReport(book, periodFor("month", "2025-12-10", settings));
    expect(dec.opening).toBe(nov.closing);
  });
  it("does not show a small share as nothing", () => {
    expect([0.0001, 0.004, 0.006, 0.5, 1].map(formatShare)).toEqual(["<1%", "<1%", "1%", "50%", "100%"]);
  });
  it("does not count transfers as income or spending", () => {
    let b = fresh();
    b = saveEntry(b, draft(b, { type: "transfer" }));
    const r = buildReport(b, periodFor("day", "2026-12-25", b.settings));
    expect([r.income, r.expense, r.net, r.closing]).toEqual([0, 0, 0, 0]);
  });
});

describe("chart data", () => {
  const book = busyBook(600);
  const settings = { weekStart: 1, yearStartMonth: 4 };

  it.each(["week", "month", "year"] as PeriodKind[])("%s balance line agrees with the accounts", (kind) => {
    const period = periodFor(kind, "2025-08-20", settings);
    const points = balanceByDay(book, period, "2027-12-31");
    expect(points[0]!.date).toBe(period.start);
    expect(points.at(-1)).toEqual({ date: period.end, balance: buildReport(book, period).closing });
    for (const p of points) expect(p.balance).toBe(sum(balancesAt(book, p.date).values()));
  });

  it("stops the line at today, or at a later entry", () => {
    let b = fresh();
    const month = periodFor("month", "2026-12-10", b.settings);
    expect(balanceByDay(b, month, "2026-12-10").at(-1)!.date).toBe("2026-12-10");
    expect(balanceByDay(b, month, "2026-11-30")).toEqual([]);
    b = saveEntry(b, draft(b));
    expect(balanceByDay(b, month, "2026-12-10").at(-1)).toEqual({ date: "2026-12-25", balance: -10000 });
  });

  it("shows a day with the six before it", () => {
    const days = weekUpTo(book, "2025-08-20");
    expect([days.length, days[0]!.start, days[6]!.end]).toEqual([7, "2025-08-14", "2025-08-20"]);
    const day = buildReport(book, periodFor("day", "2025-08-20", settings));
    expect([days[6]!.income, days[6]!.expense]).toEqual([day.income, day.expense]);
  });

  it("picks a few round, even steps that cover the data", () => {
    const ranges = [[0, 1], [0, 0], [0, 6500000], [-7662976, 34625606], [500, 500], [-900, -900], [34000000, 34625606], [0, 1e14]];
    for (const [min, max] of ranges as [number, number][]) {
      const ticks = niceTicks(min, max);
      expect(ticks[0]).toBeLessThanOrEqual(min);
      expect(ticks.at(-1)).toBeGreaterThanOrEqual(max);
      expect(ticks.length).toBeGreaterThanOrEqual(2);
      expect(ticks.length).toBeLessThanOrEqual(5);
      expect(ticks.every(Number.isInteger)).toBe(true);
      expect(new Set(ticks.slice(1).map((t, i) => t - ticks[i]!)).size).toBe(1);
    }
    expect(niceTicks(0, 6500000)).toEqual([0, 2500000, 5000000, 7500000]);
  });
});

describe("email and spreadsheet", () => {
  it("keeps typed text from becoming a spreadsheet formula or breaking columns", () => {
    let book = fresh();
    book = saveEntry(book, draft(book, { payee: '=HYPERLINK("http://x")', note: 'tea, "extra"\nmilk' }));
    const csv = entriesToCsv(book, book.entries);
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(csv).toContain('"tea, ""extra""\nmilk"');
    expect(csv.startsWith("\ufeffDate,Type,")).toBe(true);
  });
  it("does not let an address add extra recipients", () => {
    expect(mailtoUrl("a?bcc=x@example.com", "S", "B")).toBe("mailto:a%3Fbcc%3Dx@example.com?subject=S&body=B");
    expect(["a@b.co", "first.last+tag@mail.example.in"].every(isEmail)).toBe(true);
    expect(["a@b", "a b@c.co", "a@b.co,c@d.co", "a@b.co?cc=x@y.co", ""].some(isEmail)).toBe(false);
  });
  it("lists everything when it fits and says so when it does not", () => {
    const book = busyBook(400);
    const report = buildReport(book, periodFor("year", "2025-06-01", book.settings), "en-IN");
    const all = reportEmail(book, report, 1e9, "en-IN");
    expect(all.omitted).toBe(0);
    const short = reportEmail(book, report, 8000, "en-IN");
    expect(short.url.length).toBeLessThanOrEqual(8000);
    expect(short.omitted).toBeGreaterThan(0);
    expect(short.body).toContain(`${short.omitted} more not shown here`);
    expect(short.url.startsWith("mailto:asha@example.com?subject=")).toBe(true);
  });
});

describe("backups", () => {
  it("restores exactly what was saved", () => {
    const book = saveSettings(busyBook(200), { yearStartMonth: 4, autoLockMinutes: 15 });
    expect(readBook(JSON.parse(JSON.stringify(book)))).toEqual({ ...book, changesSinceBackup: 0 });
  });
  it("refuses damaged books", () => {
    let good = fresh();
    good = saveEntry(good, draft(good));
    const damage: ((b: any) => void)[] = [
      (b) => (b.version = 2), (b) => delete b.settings, (b) => (b.settings.email = "x"),
      (b) => (b.settings.currency = "???"), (b) => (b.accounts = []), (b) => (b.entries[0].amount = "100"),
      (b) => (b.entries[0].accountId = "gone"), (b) => (b.entries[0].date = "yesterday"),
      (b) => b.entries.push(b.entries[0]), (b) => (b.accounts[0].opening = 0.5), (b) => (b.settings.name = " "),
    ];
    for (const hurt of damage) {
      const copy = JSON.parse(JSON.stringify(good));
      hurt(copy);
      expect(() => readBook(copy), hurt.toString()).toThrow();
    }
  });
  it("still counts entries made while the share sheet was open", () => {
    let book = fresh();
    book = saveEntry(book, draft(book));
    const included = book.changesSinceBackup;
    book = saveEntry(book, draft(book));
    expect(markBackedUp(book, "2026-12-25T10:00:00Z", included).changesSinceBackup).toBe(1);
  });
});
