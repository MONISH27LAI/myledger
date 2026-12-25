import { useEffect, useMemo, useState } from "react";
import type { Entry } from "../core/book";
import { periodFor, periodLabel, shiftPeriod, today, type PeriodKind } from "../core/dates";
import { entriesToCsv, reportEmail } from "../core/export";
import { formatMoney } from "../core/money";
import { balanceByDay, buildReport, formatShare, weekUpTo, type CategoryTotal } from "../core/reports";
import { BalanceChart, BarChart } from "./Chart";
import { EntryRow } from "./Entries";
import { EntryForm } from "./EntryForm";
import { categoryIcon, Icon, Tile } from "./icons";
import { Choice, Cover, ErrorText, Money, useAction } from "./parts";
import { reportPicture } from "./picture";
import { csvFile, maxMailUrl, sendFiles } from "./platform";
import { locale, useBook } from "./store";

const KINDS: { value: PeriodKind; label: string }[] = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
];

export function Reports() {
  const { book, toast } = useBook();
  const { settings } = book;
  const { currency } = settings;
  const [kind, setKind] = useState<PeriodKind>("month");
  const [anchor, setAnchor] = useState(today);
  const [editing, setEditing] = useState<Entry | null>(null);
  const { busy, error, run } = useAction();

  const period = periodFor(kind, anchor, settings);
  const report = useMemo(() => buildReport(book, period, locale), [book, period.kind, period.start]);
  const mail = useMemo(() => reportEmail(book, report, maxMailUrl, locale), [book, report]);
  const now = today();
  const isCurrent = period.start <= now && now <= period.end;
  const bars = useMemo(
    () => kind === "day"
      ? { title: "The week up to this day", slots: weekUpTo(book, period.start, locale) }
      : { title: "Income and expenses", slots: report.slots },
    [book, report, kind],
  );
  const points = useMemo(() => (kind === "day" ? [] : balanceByDay(book, period, now)), [book, report, now]);
  const hasBars = bars.slots.some((s) => s.income || s.expense);

  // Drawn ahead of the tap, because a phone only opens its share sheet straight from one.
  const [picture, setPicture] = useState<File | null>(null);
  useEffect(() => {
    setPicture(null);
    if (!report.entries.length) return;
    let current = true;
    const timer = setTimeout(() => {
      reportPicture(book, report, bars, points).then((file) => current && setPicture(file), console.error);
    }, 150);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [book, report, bars, points]);
  const move = (by: 1 | -1) => setAnchor(shiftPeriod(period, by, settings).start);

  return (
    <>
      <Cover title="Reports">
        <Choice look="segments" label="Period" value={kind} options={KINDS} onChange={(k) => { setKind(k); if (isCurrent) setAnchor(now); }} />
        <div className="stepper">
          <button type="button" aria-label={`Previous ${kind}`} onClick={() => move(-1)}><Icon name="back" /></button>
          <h2 aria-live="polite">{periodLabel(period, locale)}</h2>
          <button type="button" aria-label={`Next ${kind}`} onClick={() => move(1)}><Icon name="next" /></button>
        </div>
        {!isCurrent && <button type="button" className="quiet" onClick={() => setAnchor(now)}>Back to this {kind}</button>}
      </Cover>

      <div className="split">
        <div className="aside">
          <table className="card statement">
            <caption className="sr-only">Summary for {periodLabel(period, locale)}</caption>
            <tbody>
              <tr><th scope="row">Opening balance</th><td><Money minor={report.opening} currency={currency} /></td></tr>
              <tr><th scope="row">Income</th><td><Money minor={report.income} currency={currency} signed /></td></tr>
              <tr><th scope="row">Expenses</th><td><Money minor={-report.expense} currency={currency} /></td></tr>
              <tr className="closing"><th scope="row">Closing balance</th><td><span className="total"><Money minor={report.closing} currency={currency} /></span></td></tr>
            </tbody>
          </table>
          {(report.income > 0 || report.expense > 0) && (
            <p className="net">
              {report.net === 0
                ? "Income and expenses were equal."
                : `You ${report.net > 0 ? "kept" : "spent"} ${formatMoney(Math.abs(report.net), currency, locale)} ${report.net > 0 ? "of what came in" : "more than came in"}.`}
            </p>
          )}

          {report.entries.length > 0 && (
            <section className="actions">
              <a className="button primary" href={mail.url}>Email as text</a>
              <button
                type="button" className="secondary" disabled={busy || !picture}
                onClick={() => void run(async () => {
                  const file = csvFile(`myledger-report-${kind}-${period.start}`, entriesToCsv(book, report.entries));
                  const result = await sendFiles([picture!, file], mail.subject);
                  if (result === "saved") toast("Chart picture and spreadsheet saved");
                })}
              >
                Send with charts
              </button>
              <p className="hint">
                {mail.omitted > 0 && `The text email has room for ${report.entries.length - mail.omitted} of ${report.entries.length} entries. `}
                Send with charts attaches a picture of the charts and a spreadsheet of every entry.
              </p>
              <ErrorText>{error}</ErrorText>
            </section>
          )}
        </div>

        <div>
          {!report.entries.length ? (
            <p className="empty">No entries in this {kind}.</p>
          ) : (
            <>
              {hasBars && (
                <section className="card">
                  <h3>{bars.title}</h3>
                  <BarChart
                    key={`${kind}${period.start}`} label={`${bars.title}, bar chart`}
                    slots={bars.slots} series={["income", "expense"]} currency={currency}
                  />
                </section>
              )}
              {points.length > 1 && (
                <section className="card">
                  <h3>Balance</h3>
                  <BalanceChart key={`${kind}${period.start}`} points={points} slots={report.slots} period={period} currency={currency} />
                </section>
              )}
              <Breakdown title="Where it went" kind="expense" items={report.expenses} currency={currency} />
              <Breakdown title="Where it came from" kind="income" items={report.incomes} currency={currency} />
              <section className="card scroll">
                <h3>Accounts</h3>
                <table>
                  <thead><tr><th scope="col">Account</th><th scope="col">In</th><th scope="col">Out</th><th scope="col">Closing</th></tr></thead>
                  <tbody>
                    {report.accounts.map((a) => (
                      <tr key={a.id}>
                        <th scope="row">{a.name}</th>
                        <td><Money minor={a.moneyIn} currency={currency} /></td>
                        <td><Money minor={a.moneyOut} currency={currency} /></td>
                        <td><Money minor={a.closing} currency={currency} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
              <Ledger entries={report.entries} onEdit={setEditing} />
            </>
          )}
        </div>
      </div>
      {editing && <EntryForm entry={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function Ledger({ entries, onEdit }: { entries: Entry[]; onEdit: (entry: Entry) => void }) {
  const [limit, setLimit] = useState(50);
  return (
    <section className="day">
      <h3>{entries.length.toLocaleString(locale)} {entries.length === 1 ? "entry" : "entries"}</h3>
      <div className="card rows">
        {entries.slice(0, limit).map((e) => <EntryRow key={e.id} entry={e} onClick={() => onEdit(e)} />)}
      </div>
      {entries.length > limit && (
        <button type="button" className="secondary wide" onClick={() => setLimit(limit + 100)}>Show more</button>
      )}
    </section>
  );
}

function Breakdown({ title, kind, items, currency }: { title: string; kind: "income" | "expense"; items: CategoryTotal[]; currency: string }) {
  if (!items.length) return null;
  const largest = items[0]!.amount;
  return (
    <section className="card">
      <h3>{title}</h3>
      <ul className="breakdown">
        {items.map((c) => (
          <li key={c.id}>
            <Tile icon={categoryIcon(c.name)} name={c.name} look={kind} />
            <span>{c.name}</span>
            <span><Money minor={c.amount} currency={currency} /> <small>{formatShare(c.share)}</small></span>
            <i className={kind} style={{ width: `${Math.max(1, (c.amount / largest) * 100)}%` }} />
          </li>
        ))}
      </ul>
    </section>
  );
}
