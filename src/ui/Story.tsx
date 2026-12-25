import { Icon, type IconName } from "./icons";
import { YearOfDays } from "./YearOfDays";

const FACTS: { icon: IconName; title: string; text: string }[] = [
  { icon: "reports", title: "Reports for any period", text: "A day, week, month or year, with charts and where the money went." },
  { icon: "bank", title: "Cash, bank, card and UPI", text: "All your accounts in one ledger, with internet banking." },
  { icon: "laptop", title: "Phone and PC together", text: "Connect your own Google Drive and both show the same records." },
  { icon: "lock", title: "Locked with your PIN", text: "Your records are encrypted. Only you can open them." },
  { icon: "family", title: "Room for everyone", text: "Each person has their own account, PIN and backups." },
  { icon: "mail", title: "Reports in your email", text: "Send yourself any report, with its charts and every entry." },
];

/** What fills the first pages on a computer, beside the way in. Phones go straight to the buttons. */
export function Story({ opening }: { opening: boolean }) {
  return (
    <>
      <p className="pitch">Record what you spend and earn. See it by day, week, month or year, and keep a copy wherever you choose.</p>
      <YearOfDays opening={opening} />
      <ul className="facts">
        {FACTS.map(({ icon, title, text }) => (
          <li key={title}><Icon name={icon} /><span><b>{title}</b>{text}</span></li>
        ))}
      </ul>
    </>
  );
}
