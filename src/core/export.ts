import { METHODS, paidThrough, type Book, type Entry } from "./book";
import { formatDate, periodLabel } from "./dates";
import { formatMoney, toPlainDecimal } from "./money";
import { formatShare, type Report } from "./reports";

export const TYPE_LABEL = { expense: "Expense", income: "Income", transfer: "Transfer" } as const;

/** Spreadsheets run cells that start with these as formulas, so typed text is neutralised. */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function entriesToCsv(book: Book, entries: Entry[]): string {
  const { currency } = book.settings;
  const accounts = new Map(book.accounts.map((a) => [a.id, a.name]));
  const categories = new Map(book.categories.map((c) => [c.id, c.name]));
  const header = [
    "Date", "Type", "Category", "Paid to / received from", "Note", "Account", "To account", "Method",
    "Money in", "Money out", "Transferred", "Currency",
  ];
  const rows = entries.map((e) => {
    const amount = toPlainDecimal(e.amount, currency);
    return [
      e.date,
      TYPE_LABEL[e.type],
      cell(categories.get(e.categoryId ?? "") ?? ""),
      cell(e.payee),
      cell(e.note),
      cell(accounts.get(e.accountId) ?? ""),
      cell(accounts.get(e.toAccountId ?? "") ?? ""),
      e.method ? METHODS[e.method] : "",
      e.type === "income" ? amount : "",
      e.type === "expense" ? amount : "",
      e.type === "transfer" ? amount : "",
      currency,
    ];
  });
  // The leading byte-order mark makes Excel read ₹, € and accents correctly.
  return "\ufeff" + [header, ...rows].map((r) => r.join(",")).join("\r\n") + "\r\n";
}

function entryLine(book: Book, e: Entry, locale?: string): string {
  const name = (items: { id: string; name: string }[], id?: string) =>
    items.find((i) => i.id === id)?.name ?? "";
  const where =
    e.type === "transfer"
      ? `${name(book.accounts, e.accountId)} to ${name(book.accounts, e.toAccountId)}`
      : `${name(book.categories, e.categoryId)}, ${paidThrough(e, name(book.accounts, e.accountId))}`;
  const details = [e.payee, e.note.replace(/\s+/g, " ")].filter(Boolean).join(", ");
  return `${formatDate(e.date, { day: "numeric", month: "short" }, locale)}: ${TYPE_LABEL[e.type]} ${formatMoney(e.amount, book.settings.currency, locale)}, ${where}${details ? ` (${details})` : ""}`;
}

export interface ReportEmail {
  subject: string;
  body: string;
  url: string;
  /** Entries left out because the email link would have been too long */
  omitted: number;
}

/** The address is typed by a person, so it is escaped before it goes in a link. */
export function mailtoUrl(email: string, subject: string, body: string): string {
  const at = email.lastIndexOf("@");
  const address = `${encodeURIComponent(email.slice(0, at))}@${encodeURIComponent(email.slice(at + 1))}`;
  const encode = (s: string) => encodeURIComponent(s.replace(/\r?\n/g, "\r\n"));
  return `mailto:${address}?subject=${encode(subject)}&body=${encode(body)}`;
}

/**
 * A ready-to-send email. Mail links have a practical length limit, so when a
 * period has too many entries the email says how many were left out.
 */
export function reportEmail(book: Book, report: Report, maxUrlLength: number, locale?: string): ReportEmail {
  const { currency, email, name } = book.settings;
  const money = (minor: number) => formatMoney(minor, currency, locale);
  const label = periodLabel(report.period, locale);
  const subject = `MyLedger: ${label}`;
  const totals = (title: string, items: Report["expenses"]) =>
    items.length
      ? ["", title, ...items.map((c) => `${c.name}: ${money(c.amount)} (${formatShare(c.share)})`)]
      : [];

  const summary = [
    `${name}, ${label}`,
    "",
    `Opening balance: ${money(report.opening)}`,
    `Income: ${money(report.income)}`,
    `Expenses: ${money(report.expense)}`,
    `Net: ${money(report.net)}`,
    `Closing balance: ${money(report.closing)}`,
    ...totals("EXPENSES BY CATEGORY", report.expenses),
    ...totals("INCOME BY CATEGORY", report.incomes),
    "",
    "ACCOUNTS",
    ...report.accounts.map((a) => `${a.name}: ${money(a.closing)}`),
    "",
    `ENTRIES (${report.entries.length})`,
  ];

  const lines = report.entries.map((e) => entryLine(book, e, locale));
  const compose = (count: number) => {
    const left = lines.length - count;
    return [
      ...summary,
      ...lines.slice(0, count),
      ...(left ? [`${left} more not shown here. Send with charts attaches the full list.`] : []),
    ].join("\n");
  };
  const fits = (count: number) => mailtoUrl(email, subject, compose(count)).length <= maxUrlLength;

  let count = lines.length;
  if (!fits(count)) {
    let low = 0;
    let high = count - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (fits(mid)) low = mid;
      else high = mid - 1;
    }
    count = low;
  }
  const body = compose(count);
  return { subject, body, url: mailtoUrl(email, subject, body), omitted: lines.length - count };
}
