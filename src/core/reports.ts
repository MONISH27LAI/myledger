import { balancesAt, sum, type Book, type CategoryKind, type Entry } from "./book";
import { addDays, slotsFor, type ISODate, type Period, type Slot } from "./dates";

export interface CategoryTotal {
  id: string;
  name: string;
  amount: number;
  /** 0 to 1, of all income or all expenses in the period */
  share: number;
}

export interface AccountMovement {
  id: string;
  name: string;
  opening: number;
  moneyIn: number;
  moneyOut: number;
  closing: number;
}

export interface SlotTotal extends Slot {
  income: number;
  expense: number;
}

export interface Report {
  period: Period;
  opening: number;
  income: number;
  expense: number;
  net: number;
  closing: number;
  expenses: CategoryTotal[];
  incomes: CategoryTotal[];
  accounts: AccountMovement[];
  slots: SlotTotal[];
  /** Oldest first, as in a ledger */
  entries: Entry[];
}

/** "<1%" rather than a misleading "0%" for something that was spent. */
export function formatShare(share: number): string {
  return share > 0 && share < 0.005 ? "<1%" : `${Math.round(share * 100)}%`;
}

const byDate = (a: Entry, b: Entry) =>
  a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt);

function categoryTotals(book: Book, entries: Entry[], kind: CategoryKind): CategoryTotal[] {
  const totals = new Map<string, number>();
  for (const e of entries) {
    if (e.type === kind) totals.set(e.categoryId!, (totals.get(e.categoryId!) ?? 0) + e.amount);
  }
  const all = sum(totals.values());
  const names = new Map(book.categories.map((c) => [c.id, c.name]));
  return [...totals]
    .map(([id, amount]) => ({ id, name: names.get(id) ?? "Unknown", amount, share: amount / all }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
}

function slotTotals(entries: Entry[], slots: Slot[]): SlotTotal[] {
  return slots.map((slot) => {
    const total = { ...slot, income: 0, expense: 0 };
    for (const e of entries) {
      if (e.type !== "transfer" && e.date >= slot.start && e.date <= slot.end) total[e.type] += e.amount;
    }
    return total;
  });
}

/** The seven days ending on the given one, for seeing a single day in context. */
export function weekUpTo(book: Book, date: ISODate, locale?: string): SlotTotal[] {
  return slotTotals(book.entries, slotsFor({ kind: "week", start: addDays(date, -6), end: date }, locale));
}

export interface BalancePoint {
  date: ISODate;
  balance: number;
}

/**
 * Total balance at the end of each day. Stops at today, or at the last entry if
 * that is later, so the line never runs on into days that have not happened.
 */
export function balanceByDay(book: Book, period: Period, today: ISODate): BalancePoint[] {
  const changes = new Map<ISODate, number>();
  let last = today;
  for (const e of book.entries) {
    if (e.date < period.start || e.date > period.end) continue;
    if (e.date > last) last = e.date;
    if (e.type === "transfer") continue;
    changes.set(e.date, (changes.get(e.date) ?? 0) + (e.type === "income" ? e.amount : -e.amount));
  }
  const points: BalancePoint[] = [];
  let balance = sum(balancesAt(book, addDays(period.start, -1)).values());
  for (let date = period.start; date <= period.end && date <= last; date = addDays(date, 1)) {
    balance += changes.get(date) ?? 0;
    points.push({ date, balance });
  }
  return points;
}

export function buildReport(book: Book, period: Period, locale?: string): Report {
  const entries = book.entries
    .filter((e) => e.date >= period.start && e.date <= period.end)
    .sort(byDate);
  const total = (kind: CategoryKind) => sum(entries.filter((e) => e.type === kind).map((e) => e.amount));

  const before = balancesAt(book, addDays(period.start, -1));
  const after = balancesAt(book, period.end);
  const income = total("income");
  const expense = total("expense");

  const accounts = book.accounts
    .map((a): AccountMovement => {
      const moneyIn = sum(
        entries
          .filter((e) => (e.type === "income" ? e.accountId === a.id : e.toAccountId === a.id))
          .map((e) => e.amount),
      );
      const opening = before.get(a.id)!;
      const closing = after.get(a.id)!;
      return { id: a.id, name: a.name, opening, moneyIn, moneyOut: opening + moneyIn - closing, closing };
    })
    .filter((a, i) => !book.accounts[i]!.archived || a.opening || a.closing || a.moneyIn || a.moneyOut);

  return {
    period,
    opening: sum(before.values()),
    income,
    expense,
    net: income - expense,
    closing: sum(after.values()),
    expenses: categoryTotals(book, entries, "expense"),
    incomes: categoryTotals(book, entries, "income"),
    accounts,
    slots: slotTotals(entries, slotsFor(period, locale)),
    entries,
  };
}
