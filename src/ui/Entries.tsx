import { useMemo, useState } from "react";
import { balancesAt, sum, type Entry } from "../core/book";
import { addDays, formatDate, periodFor, today } from "../core/dates";
import { TYPE_LABEL } from "../core/export";
import { toPlainDecimal } from "../core/money";
import { weekUpTo } from "../core/reports";
import { BackupSheet } from "./BackupSheet";
import { BarChart } from "./Chart";
import { EntryForm } from "./EntryForm";
import { categoryIcon, Icon, Tile } from "./icons";
import { BigMoney, Cover, Money } from "./parts";
import { locale, useBook } from "./store";

const PAGE = 100;
const DAY_MS = 86_400_000;

export function useNames() {
  const { book } = useBook();
  return useMemo(() => {
    const names = new Map([...book.accounts, ...book.categories].map((x) => [x.id, x.name]));
    return (id: string | undefined) => names.get(id ?? "") ?? "";
  }, [book.accounts, book.categories]);
}

export function Entries({ onAdd }: { onAdd: () => void }) {
  const { book } = useBook();
  const { currency } = book.settings;
  const nameOf = useNames();
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [backingUp, setBackingUp] = useState(false);

  const now = today();
  const month = periodFor("month", now, book.settings);
  const monthName = formatDate(now, { month: "short" }, locale);
  const totals = useMemo(() => {
    const add = (type: Entry["type"], from: string, to: string) =>
      sum(book.entries.filter((e) => e.type === type && e.date >= from && e.date <= to).map((e) => e.amount));
    return {
      balance: sum(balancesAt(book, now).values()),
      spentToday: add("expense", now, now),
      income: add("income", month.start, month.end),
      expense: add("expense", month.start, month.end),
    };
  }, [book, now, month.start, month.end]);

  const week = useMemo(() => weekUpTo(book, now, locale), [book, now]);

  const found = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return book.entries
      .filter((e) => {
        if (!words.length) return true;
        const text = [
          e.payee, e.note, nameOf(e.categoryId), nameOf(e.accountId), nameOf(e.toAccountId),
          TYPE_LABEL[e.type], toPlainDecimal(e.amount, currency), e.date,
        ].join(" ").toLowerCase();
        return words.every((w) => text.includes(w));
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [book.entries, query, nameOf, currency]);

  const days = useMemo(() => {
    const groups = new Map<string, Entry[]>();
    for (const e of found.slice(0, limit)) {
      const group = groups.get(e.date);
      if (group) group.push(e);
      else groups.set(e.date, [e]);
    }
    return [...groups];
  }, [found, limit]);

  const waiting = book.changesSinceBackup;
  const backupDue = waiting > 0 && (!book.lastBackupAt || Date.now() - Date.parse(book.lastBackupAt) > DAY_MS);

  return (
    <>
      <Cover title={`${book.settings.name}'s daybook`} sun>
        <p className="balance"><span>Balance</span><BigMoney minor={totals.balance} currency={currency} /></p>
      </Cover>
      <dl className="card figures">
        <div><dt>Spent today</dt><dd><Money minor={totals.spentToday} currency={currency} /></dd></div>
        <div><dt>Spent in {monthName}</dt><dd><Money minor={totals.expense} currency={currency} /></dd></div>
        <div><dt>Earned in {monthName}</dt><dd><Money minor={totals.income} currency={currency} /></dd></div>
      </dl>

      {backupDue && (
        <section className="notice">
          <p>{waiting === 1 ? "1 change is" : `${waiting.toLocaleString(locale)} changes are`} only on this phone.</p>
          <button type="button" className="secondary" onClick={() => setBackingUp(true)}>Back up to email</button>
        </section>
      )}

      {week.some((day) => day.expense > 0) && (
        <section className="card">
          <h2>Spent in the last 7 days</h2>
          <BarChart label="Spending in the last 7 days, bar chart" slots={week} series={["expense"]} currency={currency} />
        </section>
      )}

      {book.entries.length === 0 ? (
        <section className="empty">
          <p>Your entries will be listed here, newest first.</p>
          <button type="button" className="primary" onClick={onAdd}>Add your first entry</button>
        </section>
      ) : (
        <>
          <div className="search">
            <Icon name="search" />
            <input
              type="search" aria-label="Search entries" placeholder="Search entries"
              value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }}
            />
          </div>
          {!found.length && <p className="empty">Nothing matches "{query}".</p>}
          {days.map(([date, entries]) => (
            <section key={date} className="day">
              <h2>{dayTitle(date, now)}</h2>
              <div className="rows card">
                {entries.map((e) => <EntryRow key={e.id} entry={e} onClick={() => setEditing(e)} />)}
              </div>
            </section>
          ))}
          {found.length > limit && (
            <button type="button" className="secondary wide" onClick={() => setLimit(limit + PAGE)}>Show older entries</button>
          )}
        </>
      )}
      {editing && <EntryForm entry={editing} onClose={() => setEditing(null)} />}
      {backingUp && <BackupSheet onClose={() => setBackingUp(false)} />}
    </>
  );
}

function dayTitle(date: string, now: string): string {
  if (date === now) return "Today";
  if (date === addDays(now, -1)) return "Yesterday";
  return formatDate(
    date,
    { weekday: "short", day: "numeric", month: "short", ...(date.slice(0, 4) !== now.slice(0, 4) && { year: "numeric" }) },
    locale,
  );
}

export function EntryRow({ entry: e, onClick }: { entry: Entry; onClick: () => void }) {
  const { book } = useBook();
  const nameOf = useNames();
  const isTransfer = e.type === "transfer";
  const title = e.payee || (isTransfer ? "Transfer" : nameOf(e.categoryId));
  const details = [
    e.payee && !isTransfer && nameOf(e.categoryId),
    isTransfer ? `${nameOf(e.accountId)} to ${nameOf(e.toAccountId)}` : nameOf(e.accountId),
    e.note,
  ].filter(Boolean).join(" · ");
  return (
    <button type="button" className="row" onClick={onClick}>
      <Tile icon={isTransfer ? "transfer" : categoryIcon(nameOf(e.categoryId))} name={nameOf(e.categoryId)} look={e.type} />
      <span className="grow">
        <span className="title">{title}</span>
        <span className="details">{details}</span>
      </span>
      <span className={`amount ${e.type}`}>
        <Money minor={e.type === "expense" ? -e.amount : e.amount} currency={book.settings.currency} signed={!isTransfer} />
      </span>
    </button>
  );
}
