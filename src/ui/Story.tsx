import { currencyDecimals, formatMoney, guessCurrency } from "../core/money";
import type { EntryType } from "../core/book";
import { categoryIcon, Icon, Tile, type IconName } from "./icons";
import { DEVICE } from "./platform";
import { locale } from "./store";

const FACTS: { icon: IconName; title: string; text: string }[] = [
  { icon: "reports", title: "Reports for any period", text: "A day, week, month or year, with charts and where the money went." },
  { icon: "bank", title: "Cash, bank, card and UPI", text: "All your accounts in one ledger, with internet banking and transfers." },
  { icon: "laptop", title: "Phone and computer together", text: "Connect your own Google Drive and both show the same records." },
  { icon: "lock", title: "Locked with your PIN", text: `Records are encrypted on this ${DEVICE}. Only you can open them.` },
  { icon: "family", title: "Room for everyone", text: "Each person has their own account, PIN and backups." },
  { icon: "mail", title: "Reports in your email", text: "Send yourself any report, with its charts and every entry." },
];

/** A made-up week. The totals are added up from it, so the picture always agrees with itself. */
const SPENT = [120, 299, 90, 460, 210, 540, 300];
const EARNED = 5000;
const LATEST: { name: string; where: string; type: EntryType; amount: number }[] = [
  { name: "Fuel", where: "Sunday, credit card", type: "expense", amount: SPENT[6]! },
  { name: "Shopping", where: "Saturday, bank", type: "expense", amount: SPENT[5]! },
  { name: "Freelance", where: "Friday, bank", type: "income", amount: EARNED },
];

const currency = guessCurrency(locale);
const show = (amount: number) =>
  formatMoney(amount * 10 ** currencyDecimals(currency), currency, locale).replace(/[.,]0+(?=\D*$)/, "");
const day = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });

/** What fills the first pages on a computer, beside the way in. Phones go straight to the buttons. */
export function Story() {
  const total = SPENT.reduce((a, b) => a + b, 0);
  const most = Math.max(...SPENT);
  return (
    <>
      <p className="pitch">Record what you spend and earn. See it by day, week, month or year, and keep a copy wherever you choose.</p>
      <figure className="sample">
        <div>
          <figcaption>An example week</figcaption>
          <dl>
            <div className="left"><dt>Left over</dt><dd><span className="total">{show(EARNED - total)}</span></dd></div>
            <div><dt>Income</dt><dd className="income">{show(EARNED)}</dd></div>
            <div><dt>Expenses</dt><dd className="expense">{show(total)}</dd></div>
          </dl>
        </div>
        <div className="week" role="img" aria-label={`Spending on each day of the example week, at most ${show(most)}`}>
          {SPENT.map((amount, i) => (
            <span key={i}>
              {amount === most && <b>{show(amount)}</b>}
              <i style={{ height: `${(amount / most) * 100}%` }} />
              <small>{day.format(Date.UTC(2026, 0, 5 + i))}</small>
            </span>
          ))}
        </div>
        <ul>
          {LATEST.map(({ name, where, type, amount }) => (
            <li key={name}>
              <Tile icon={categoryIcon(name)} look={type} />
              <span><b>{name}</b><small>{where}</small></span>
              <b className={type}>{type === "income" ? "+" : "−"}{show(amount)}</b>
            </li>
          ))}
        </ul>
      </figure>
      <ul className="facts">
        {FACTS.map(({ icon, title, text }) => (
          <li key={title}><Icon name={icon} /><span><b>{title}</b>{text}</span></li>
        ))}
      </ul>
    </>
  );
}
