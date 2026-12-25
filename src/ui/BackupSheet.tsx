import { useEffect, useState } from "react";
import { markBackedUp } from "../core/book";
import { today } from "../core/dates";
import { entriesToCsv, mailtoUrl } from "../core/export";
import { writeBackup } from "../storage/backup";
import { ErrorText, Field, Sheet, useAction } from "./parts";
import { backupFile, canShare, csvFile, sendFiles } from "./platform";
import { useBook } from "./store";

interface Ready {
  files: File[];
  at: string;
  changes: number;
}

export function BackupSheet({ onClose }: { onClose: () => void }) {
  const { book, update, toast } = useBook();
  const { email } = book.settings;
  const [protect, setProtect] = useState(false);
  const [password, setPassword] = useState("");
  const [ready, setReady] = useState<Ready | null>(null);
  const [saved, setSaved] = useState(false);
  const { busy, error, run, onSubmit } = useAction();

  async function prepare(secret?: string) {
    const at = new Date().toISOString();
    const name = `daybook-backup-${today()}`;
    const files = [backupFile(name, await writeBackup(book, at, secret))];
    // A readable spreadsheet beside a password-protected file would defeat the password.
    if (!secret) files.push(csvFile(`daybook-entries-${today()}`, entriesToCsv(book, book.entries.toSorted((a, b) => a.date.localeCompare(b.date)))));
    setReady({ files, at, changes: book.changesSinceBackup });
  }

  // The files are made before the tap, because a phone only opens its share
  // sheet when the tap leads to it directly.
  useEffect(() => {
    if (!protect) void run(() => prepare());
  }, [protect]);

  const shares = ready && canShare(ready.files);

  return (
    <Sheet title="Back up to email" onClose={onClose}>
      <p>
        A backup holds every entry, account and category. It can bring everything back if you lose this phone or forget your PIN.
      </p>
      <label className="check">
        <input
          type="checkbox" checked={protect}
          onChange={(e) => { setProtect(e.target.checked); setReady(null); setPassword(""); setSaved(false); }}
        />
        <span>Protect it with a password</span>
      </label>
      {protect && !ready ? (
        <form onSubmit={onSubmit(() => prepare(password))}>
          <Field label="Backup password" hint="Keep it somewhere safe. The backup cannot be opened without it.">
            {(id) => <input id={id} type="password" minLength={8} required autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
          </Field>
          <ErrorText>{error}</ErrorText>
          <button className="primary" disabled={busy}>{busy ? "Protecting…" : "Continue"}</button>
        </form>
      ) : (
        <>
          {ready && (
            <ul className="files">
              {ready.files.map((f) => <li key={f.name}>{f.name}</li>)}
            </ul>
          )}
          {!protect && <p className="hint">Without a password, anyone who can read your email can read these files.</p>}
          <CopyAddress email={email} />
          <p className="hint">
            {shares
              ? "Next, choose Mail, paste your address and send."
              : "This browser cannot attach files by itself. Save them, then attach them to the email."}
          </p>
          <ErrorText>{error}</ErrorText>
          <button
            type="button" className="primary" disabled={!ready || busy}
            onClick={() => void run(async () => {
              const { files, at, changes } = ready!;
              const result = await sendFiles(files, `Daybook backup ${today()}`);
              if (result === "cancelled") return;
              await update((b) => markBackedUp(b, at, changes));
              if (result === "saved") return setSaved(true);
              toast("Backup handed to your phone's share sheet");
              onClose();
            })}
          >
            {shares ? "Send backup" : "Save backup files"}
          </button>
          {saved && (
            <a className="button secondary" href={mailtoUrl(email, `Daybook backup ${today()}`, "Attach the Daybook backup files you just saved.")}>
              Open the email
            </a>
          )}
        </>
      )}
    </Sheet>
  );
}

export function CopyAddress({ email }: { email: string }) {
  const [state, setState] = useState("Copy");
  return (
    <p className="copy">
      <span>{email}</span>
      <button
        type="button" className="secondary"
        onClick={() => navigator.clipboard.writeText(email).then(() => setState("Copied"), () => setState("Not allowed"))}
      >
        {state}
      </button>
    </p>
  );
}
