import { useMemo, useState } from "react";
import {
  BookError, deleteEntry, LIMITS, METHODS, saveCategory, saveEntry, type CategoryKind, type Entry, type EntryType, type Method,
} from "../core/book";
import { today } from "../core/dates";
import { parseAmount, toPlainDecimal } from "../core/money";
import { ACCOUNT_ICONS, categoryIcon, Icon, METHOD_ICONS } from "./icons";
import { Choice, ErrorText, Field, Sheet, useAction } from "./parts";
import { locale, useBook } from "./store";

/** With more categories than this, the form starts with the ones used most. */
const SHORT_LIST = 9;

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
  const [method, setMethod] = useState((entry ?? latest)?.method);
  const [toAccountId, setToAccountId] = useState(entry?.toAccountId);
  const [date, setDate] = useState(entry?.date ?? today());
  const [payee, setPayee] = useState(entry?.payee ?? "");
  const [note, setNote] = useState(entry?.note ?? "");
  const [allCategories, setAllCategories] = useState(false);
  /** Stays in the short list while the form is open, even after another is tapped */
  const [kept, setKept] = useState(entry?.categoryId);
  const [addingCategory, setAddingCategory] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { busy, error, run, onSubmit } = useAction();

  // Hidden accounts and categories stay available on the entries that use them.
  const accounts = book.accounts
    .filter((a) => !a.archived || a.id === entry?.accountId || a.id === entry?.toAccountId)
    .map((a) => ({ value: a.id, label: a.name, icon: ACCOUNT_ICONS[a.kind] }));
  const categories = book.categories
    .filter((c) => c.kind === type && (!c.archived || c.id === entry?.categoryId))
    .map((c) => ({ value: c.id, label: c.name, icon: categoryIcon(c.name) }));
  const uses = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of book.entries) if (e.categoryId) counts.set(e.categoryId, (counts.get(e.categoryId) ?? 0) + 1);
    return counts;
  }, [book.entries]);
  // Most used first, then ones people added themselves, which have no ready-made symbol.
  const short = categories
    .toSorted((a, b) => (uses.get(b.value) ?? 0) - (uses.get(a.value) ?? 0) || Number(!!a.icon) - Number(!!b.icon))
    .slice(0, SHORT_LIST);
  const listed = allCategories
    ? categories
    : categories.filter((c) => short.includes(c) || c.value === categoryId || c.value === kept);

  // UPI and internet banking move money in a bank account, so they need one and change its balance.
  const banks = book.accounts.filter((a) => (a.kind === "bank" && !a.archived) || (entry?.method && a.id === entry.accountId));
  const bank = banks.find((a) => a.id === accountId);
  const via = type !== "transfer" && bank ? method : undefined;
  const methods = type === "transfer" || !banks.length ? [] : (Object.keys(METHODS) as Method[])
    .filter((m) => m === via || !accounts.some((a) => a.label.toLowerCase() === METHODS[m].toLowerCase()))
    .map((m) => ({ value: m, label: METHODS[m], icon: METHOD_ICONS[m] }));
  const pay = (choice: string) => {
    const chosen = methods.find((m) => m.value === choice)?.value;
    setMethod(chosen);
    if (!chosen) return setAccountId(choice);
    if (!bank) setAccountId((book.entries.findLast((e) => banks.some((b) => b.id === e.accountId))?.accountId ?? banks[0]!.id));
  };

  const targets = accounts.filter((a) => a.value !== accountId);
  const target = targets.find((a) => a.value === toAccountId) ?? (targets.length === 1 ? targets[0] : undefined);
  const payees = useMemo(
    () => [...new Set(book.entries.toReversed().map((e) => e.payee).filter(Boolean))].slice(0, 200),
    [book.entries],
  );

  return (
    <>
      <Sheet title={entry ? "Edit entry" : "New entry"} onClose={onClose}>
        <form
          onSubmit={onSubmit(async () => {
            const minor = parseAmount(amount, currency, locale);
            if (minor === null) throw new BookError("Enter the amount as a number, like 250 or 99.50.");
            await update((b) => saveEntry(b, { type, date, amount: minor, accountId, toAccountId: target?.value, categoryId, method: via, payee, note }, entry?.id));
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
          {type !== "transfer" && (
            <Choice label="Category" value={categoryId} options={listed} onChange={setCategoryId}>
              {listed.length < categories.length && (
                <button type="button" onClick={() => setAllCategories(true)}>Show all {categories.length}</button>
              )}
              <button type="button" onClick={() => setAddingCategory(true)}><Icon name="plus" />New category</button>
            </Choice>
          )}
          <Choice
            label={type === "transfer" ? "From" : type === "income" ? "Received in" : "Paid from"}
            value={via ?? accountId} options={[...accounts, ...methods]} onChange={pay}
          />
          {via && bank && (banks.length > 1 ? (
            <Choice
              label={`${METHODS[via]} account`} value={bank.id} onChange={setAccountId}
              options={banks.map((a) => ({ value: a.id, label: a.name, icon: ACCOUNT_ICONS[a.kind] }))}
            />
          ) : (
            <p className="hint">{type === "income" ? `The money goes into ${bank.name}.` : `The money comes out of ${bank.name}.`}</p>
          ))}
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
      {addingCategory && type !== "transfer" && (
        <NewCategory kind={type} onAdded={(id) => { setCategoryId(id); setKept(id); }} onClose={() => setAddingCategory(false)} />
      )}
    </>
  );
}

function NewCategory({ kind, onAdded, onClose }: { kind: CategoryKind; onAdded: (id: string) => void; onClose: () => void }) {
  const { update } = useBook();
  const [name, setName] = useState("");
  const { busy, error, onSubmit } = useAction();
  return (
    <Sheet title={`New ${kind} category`} onClose={onClose}>
      <form onSubmit={onSubmit(async () => {
        const typed = name.trim().toLowerCase();
        let id = "";
        await update((book) => {
          // One with this name may be hidden, or just not in the short list. Use it rather than refuse.
          const same = book.categories.find((c) => c.kind === kind && c.name.toLowerCase() === typed);
          const next = same && !same.archived ? book : saveCategory(book, { name: same?.name ?? name, kind }, same?.id);
          id = same?.id ?? next.categories.at(-1)!.id;
          return next;
        });
        onAdded(id);
        onClose();
      })}>
        <Field label="Name" hint="You can rename or hide categories in Settings.">
          {(id) => <input id={id} data-start="" value={name} maxLength={LIMITS.name} required onChange={(e) => setName(e.target.value)} />}
        </Field>
        <ErrorText>{error}</ErrorText>
        <button className="primary" disabled={busy}>Add category</button>
      </form>
    </Sheet>
  );
}
