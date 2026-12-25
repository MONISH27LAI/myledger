import { useState } from "react";
import { balancesAt, BookError, isAccountUsed, LIMITS, removeAccount, saveAccount, sum, type Account, type AccountKind } from "../core/book";
import { today } from "../core/dates";
import { parseAmount, toPlainDecimal } from "../core/money";
import { ACCOUNT_ICONS, Tile } from "./icons";
import { BigMoney, Choice, Cover, ErrorText, Field, Money, Sheet, useAction } from "./parts";
import { locale, useBook } from "./store";

const KIND_LABEL: Record<AccountKind, string> = { cash: "Cash", bank: "Bank", card: "Credit card", other: "Other" };

export function Accounts() {
  const { book } = useBook();
  const { currency } = book.settings;
  const [editing, setEditing] = useState<Account | "new" | null>(null);
  const balances = balancesAt(book, today());
  const active = book.accounts.filter((a) => !a.archived);
  const hidden = book.accounts.filter((a) => a.archived);

  const rows = (accounts: Account[]) => (
    <div className="card rows accounts">
      {accounts.map((a) => (
        <button key={a.id} type="button" className="row" onClick={() => setEditing(a)}>
          <Tile icon={ACCOUNT_ICONS[a.kind]} />
          <span className="grow">
            <span className="title">{a.name}</span>
            <span className="details">{KIND_LABEL[a.kind]}</span>
          </span>
          <span className="amount"><Money minor={balances.get(a.id)!} currency={currency} /></span>
        </button>
      ))}
    </div>
  );

  return (
    <>
      <Cover title="Accounts">
        <p className="balance"><span>All accounts, today</span><BigMoney minor={sum(balances.values())} currency={currency} /></p>
      </Cover>
      {rows(active)}
      <button type="button" className="secondary wide" onClick={() => setEditing("new")}>Add account</button>
      {hidden.length > 0 && <section className="day"><h2>Hidden</h2>{rows(hidden)}</section>}
      {editing && <AccountForm account={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function AccountForm({ account, onClose }: { account?: Account; onClose: () => void }) {
  const { book, update, toast } = useBook();
  const { currency } = book.settings;
  const [name, setName] = useState(account?.name ?? "");
  const [kind, setKind] = useState<AccountKind>(account?.kind ?? "bank");
  const [opening, setOpening] = useState(account ? toPlainDecimal(Math.abs(account.opening), currency) : "");
  const [owed, setOwed] = useState((account?.opening ?? 0) < 0);
  const { busy, error, run, onSubmit } = useAction();
  const used = account && isAccountUsed(book, account.id);

  return (
    <Sheet title={account ? "Edit account" : "New account"} onClose={onClose}>
      <form
        onSubmit={onSubmit(async () => {
          const amount = opening.trim() ? parseAmount(opening, currency, locale) : 0;
          if (amount === null) throw new BookError("Enter the opening balance as a number, like 2500.");
          await update((b) => saveAccount(b, { name, kind, opening: owed && amount ? -amount : amount }, account?.id));
          toast(account?.archived ? "Account shown again" : "Account saved");
          onClose();
        })}
      >
        <Field label="Name">
          {(id) => <input id={id} value={name} maxLength={LIMITS.name} required onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Choice
          label="Type" value={kind}
          options={(Object.keys(KIND_LABEL) as AccountKind[]).map((k) => ({ value: k, label: KIND_LABEL[k], icon: ACCOUNT_ICONS[k] }))}
          onChange={(k) => { setKind(k); if (!account && k === "card") setOwed(true); }}
        />
        <Field label={`Opening balance (${currency})`} hint="What it held before your first entry here.">
          {(id) => <input id={id} inputMode="decimal" placeholder="0" value={opening} onChange={(e) => setOpening(e.target.value)} />}
        </Field>
        <label className="check">
          <input type="checkbox" checked={owed} onChange={(e) => setOwed(e.target.checked)} />
          <span>This is money I owe</span>
        </label>
        <ErrorText>{error}</ErrorText>
        <button className="primary" disabled={busy}>{account?.archived ? "Save and show again" : "Save account"}</button>
        {account && !account.archived && (
          <button
            type="button" className="danger" disabled={busy}
            onClick={() => void run(async () => {
              await update((b) => removeAccount(b, account.id));
              toast(used ? "Account hidden. Its past entries are kept." : "Account deleted");
              onClose();
            })}
          >
            {used ? "Hide from new entries" : "Delete account"}
          </button>
        )}
      </form>
    </Sheet>
  );
}
