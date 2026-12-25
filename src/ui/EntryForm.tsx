import { useMemo, useState } from "react";
import { BookError, deleteEntry, LIMITS, saveEntry, type Entry, type EntryType } from "../core/book";
import { today } from "../core/dates";
import { parseAmount, toPlainDecimal } from "../core/money";
import { ACCOUNT_ICONS, categoryIcon } from "./icons";
import { Choice, ErrorText, Field, Sheet, useAction } from "./parts";
import { locale, useBook } from "./store";

export function EntryForm({ entry, onClose }: { entry?: Entry; onClose: () => void }) {
  const { book, update, toast } = useBook();
  const { currency } = book.settings;
  const latest = book.entries.at(-1);
  const active = book.accounts.filter((a) => !a.archived);

  const [type, setType] = useState<EntryType>(entry?.type ?? "expense");
  const [amount, setAmount] = useState(entry ? toPlainDecimal(entry.amount, currency) : "");
  const [categoryId, setCategoryId] = useState(entry?.categoryId);
  const [accountId, setAccountId] = useState(
    entry?.accountId ?? active.find((a) => a.id === latest?.accountId)?.id ?? active[0]!.id,
  );
  const [toAccountId, setToAccountId] = useState(entry?.toAccountId);
  const [date, setDate] = useState(entry?.date ?? today());
  const [payee, setPayee] = useState(entry?.payee ?? "");
  const [note, setNote] = useState(entry?.note ?? "");
  const [confirming, setConfirming] = useState(false);
  const { busy, error, run, onSubmit } = useAction();

  // Hidden accounts and categories stay available on the entries that use them.
  const accounts = book.accounts
    .filter((a) => !a.archived || a.id === entry?.accountId || a.id === entry?.toAccountId)
    .map((a) => ({ value: a.id, label: a.name, icon: ACCOUNT_ICONS[a.kind] }));
  const categories = book.categories
    .filter((c) => c.kind === type && (!c.archived || c.id === entry?.categoryId))
    .map((c) => ({ value: c.id, label: c.name, icon: categoryIcon(c.name) }));
  const targets = accounts.filter((a) => a.value !== accountId);
  const target = targets.find((a) => a.value === toAccountId) ?? (targets.length === 1 ? targets[0] : undefined);
  const payees = useMemo(
    () => [...new Set(book.entries.toReversed().map((e) => e.payee).filter(Boolean))].slice(0, 200),
    [book.entries],
  );

  return (
    <Sheet title={entry ? "Edit entry" : "New entry"} onClose={onClose}>
      <form
        onSubmit={onSubmit(async () => {
          const minor = parseAmount(amount, currency, locale);
          if (minor === null) throw new BookError("Enter the amount as a number, like 250 or 99.50.");
          await update((b) => saveEntry(b, { type, date, amount: minor, accountId, toAccountId: target?.value, categoryId, payee, note }, entry?.id));
          toast(entry ? "Entry updated" : "Entry added");
          onClose();
        })}
      >
        <Choice
          look="segments" label="Type" value={type}
          options={[{ value: "expense", label: "Expense" }, { value: "income", label: "Income" }, { value: "transfer", label: "Transfer" }]}
          onChange={(next) => { setType(next); setCategoryId(next === entry?.type ? entry.categoryId : undefined); }}
        />
        <Field label={`Amount (${currency})`}>
          {(id) => (
            <input
              id={id} className="big" inputMode="decimal" autoComplete="off" data-start={entry ? undefined : ""} required
              placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)}
            />
          )}
        </Field>
        {type !== "transfer" && <Choice label="Category" value={categoryId} options={categories} onChange={setCategoryId} />}
        <Choice
          label={type === "transfer" ? "From" : type === "income" ? "Received in" : "Paid from"}
          value={accountId} options={accounts} onChange={setAccountId}
        />
        {type === "transfer" && (
          <Choice label="To" value={target?.value} options={targets} onChange={setToAccountId} />
        )}
        <Field label="Date">
          {(id) => <input id={id} type="date" required value={date} onChange={(e) => setDate(e.target.value)} />}
        </Field>
        <Field label={type === "income" ? "Received from (optional)" : type === "transfer" ? "Description (optional)" : "Paid to (optional)"}>
          {(id) => (
            <>
              <input id={id} value={payee} maxLength={LIMITS.payee} list={`${id}-past`} autoComplete="off" onChange={(e) => setPayee(e.target.value)} />
              <datalist id={`${id}-past`}>{payees.map((p) => <option key={p} value={p} />)}</datalist>
            </>
          )}
        </Field>
        <Field label="Note (optional)">
          {(id) => <textarea id={id} rows={2} value={note} maxLength={LIMITS.note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
        <ErrorText>{error}</ErrorText>
        <button className="primary" disabled={busy}>{entry ? "Save changes" : "Add entry"}</button>
        {entry && (
          <button
            type="button" className="danger" disabled={busy}
            onClick={() => {
              if (!confirming) return setConfirming(true);
              void run(async () => {
                await update((b) => deleteEntry(b, entry.id));
                toast("Entry deleted");
                onClose();
              });
            }}
          >
            {confirming ? "Tap again to delete for good" : "Delete entry"}
          </button>
        )}
      </form>
    </Sheet>
  );
}
