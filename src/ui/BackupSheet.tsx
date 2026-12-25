import { useEffect, useState } from "react";
import { isAutomatic, markBackedUp, planBackup, type BackupPlace } from "../core/book";
import { today } from "../core/dates";
import { entriesToCsv, mailtoUrl } from "../core/export";
import { writeBackup } from "../storage/backup";
import { checkServer } from "../storage/destinations";
import { connectGoogle } from "../storage/google";
import { useAutoBackup } from "./AutoBackup";
import type { IconName } from "./icons";
import { Choice, ErrorText, Field, Sheet, useAction } from "./parts";
import { backupFile, canShare, csvFile, isPhone, sendFiles } from "./platform";
import { locale, useBook } from "./store";

const PLACES: { value: BackupPlace; label: string; icon: IconName }[] = [
  { value: "drive", label: "Google Drive", icon: "cloud" },
  { value: "file", label: "Phone or PC", icon: "device" },
  { value: "server", label: "My server", icon: "server" },
  { value: "email", label: "Email", icon: "mail" },
];

export const placeLabel = (to: BackupPlace) => PLACES.find((p) => p.value === to)!.label;

const lastBackup = (at: string | null) =>
  at ? `Last made ${new Date(at).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}` : "Never made";

export function BackupSheet({ onClose }: { onClose: () => void }) {
  const { book, update } = useBook();
  const { to } = book.backup;
  const { error, run } = useAction();
  return (
    <Sheet title="Backup" onClose={onClose}>
      <p>
        A backup holds every entry, account and category. It can bring everything back if you lose this phone or forget your PIN.
      </p>
      <Choice label="Keep backups in" value={to} options={PLACES} onChange={(place) => void run(() => update((b) => planBackup(b, { to: place })))} />
      <ErrorText>{error}</ErrorText>
      {to === "drive" ? <Drive /> : to === "server" ? <Server /> : <SendFiles key={to} to={to} onClose={onClose} />}
    </Sheet>
  );
}

function Drive() {
  const { book, profileId, update } = useBook();
  const { busy, error, run } = useAction();
  const auto = useAutoBackup();
  if (book.backup.drive) {
    return (
      <>
        <Automatic place="your Google Drive, in a folder called MyLedger backups" />
        <button type="button" className="quiet danger-text" disabled={busy} onClick={() => void run(() => update((b) => planBackup(b, { drive: undefined })))}>
          Disconnect Google Drive
        </button>
        <ErrorText>{error}</ErrorText>
      </>
    );
  }
  return (
    <>
      <p>
        Connect once, and MyLedger backs up to your own Google Drive by itself whenever it is open and online. It can see only the
        files it makes there, nothing else in your Drive. <a href="./privacy/">Privacy policy</a>
      </p>
      <ErrorText>{error || auto.error}</ErrorText>
      <button type="button" className="primary" disabled={busy} onClick={() => void run(() => connectGoogle(profileId))}>
        {busy ? "Opening Google…" : "Connect Google Drive"}
      </button>
      <p className="hint">Google opens to ask for your permission. When you come back, enter your PIN to finish.</p>
    </>
  );
}

function Server() {
  const { book, update, toast } = useBook();
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const { busy, error, run, onSubmit } = useAction();
  const { server } = book.backup;
  if (server) {
    return (
      <>
        <Automatic place={new URL(server.url).host} />
        <button type="button" className="quiet danger-text" disabled={busy} onClick={() => void run(() => update((b) => planBackup(b, { server: undefined })))}>
          Disconnect this server
        </button>
        <ErrorText>{error}</ErrorText>
      </>
    );
  }
  return (
    <form onSubmit={onSubmit(async () => {
      const checked = await checkServer({ url, key });
      await update((b) => planBackup(b, { server: checked }));
      toast("Server connected");
    })}>
      <p>
        For people who run their own server, or want automatic backups on a PC that stays on. MyLedger's project page has a small
        server program and the steps to set it up.
      </p>
      <Field label="Server address">
        {(id) => <input id={id} type="url" inputMode="url" autoCapitalize="none" autoComplete="off" placeholder="https://" required value={url} onChange={(e) => setUrl(e.target.value)} />}
      </Field>
      <Field label="Server key" hint="The key you chose when you started the server.">
        {(id) => <input id={id} type="password" autoComplete="off" required value={key} onChange={(e) => setKey(e.target.value)} />}
      </Field>
      <ErrorText>{error}</ErrorText>
      <button className="primary" disabled={busy}>{busy ? "Checking…" : "Connect server"}</button>
    </form>
  );
}

/** What someone sees once backups run by themselves. */
function Automatic({ place }: { place: string }) {
  const { book, update } = useBook();
  const { busy, error, backUpNow } = useAutoBackup();
  const [choosing, setChoosing] = useState(false);
  const [password, setPassword] = useState("");
  const action = useAction();
  const waiting = book.changesSinceBackup;
  const locked = Boolean(book.backup.password);
  return (
    <>
      <p>MyLedger backs up by itself to {place}, a few seconds after each change, whenever it is open and online.</p>
      <p className="status" role="status">
        {busy ? "Backing up…" : waiting ? `${waiting === 1 ? "1 change" : `${waiting.toLocaleString(locale)} changes`} waiting` : "Everything is backed up"}
        <span className="hint">{lastBackup(book.lastBackupAt)}</span>
      </p>
      {error && <ErrorText>{`${error} MyLedger will keep trying.`}</ErrorText>}
      <button type="button" className="primary" disabled={busy} onClick={() => void backUpNow()}>Back up now</button>
      <label className="check">
        <input
          type="checkbox" checked={locked || choosing}
          onChange={(e) => {
            setPassword("");
            setChoosing(e.target.checked);
            if (locked) void action.run(() => update((b) => planBackup(b, { password: undefined })));
          }}
        />
        <span>Protect backups with a password</span>
      </label>
      {choosing && !locked && (
        <form onSubmit={action.onSubmit(async () => {
          await update((b) => planBackup(b, { password }));
          setChoosing(false);
        })}>
          <PasswordField value={password} onChange={setPassword} />
          <button className="secondary" disabled={action.busy}>Use this password</button>
        </form>
      )}
      <ErrorText>{action.error}</ErrorText>
      <p className="hint">
        {locked
          ? "This month's backup needs your password to open. Months saved before you set it may not."
          : "Without a password, anyone who can open that place can read your backups."}
      </p>
    </>
  );
}

function PasswordField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <Field label="Backup password" hint="Keep it somewhere safe. The backup cannot be opened without it.">
      {(id) => <input id={id} type="password" minLength={8} required autoComplete="new-password" value={value} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

interface Ready {
  files: File[];
  at: string;
  changes: number;
}

/** Places a web app may not write to by itself, so each backup takes a tap. */
function SendFiles({ to, onClose }: { to: "file" | "email"; onClose: () => void }) {
  const { book, update, toast } = useBook();
  const { email } = book.settings;
  const [protect, setProtect] = useState(false);
  const [password, setPassword] = useState("");
  const [ready, setReady] = useState<Ready | null>(null);
  const [saved, setSaved] = useState(false);
  const { busy, error, run, onSubmit } = useAction();

  async function prepare(secret?: string) {
    const at = new Date().toISOString();
    const name = `myledger-backup-${today()}`;
    const files = [backupFile(name, await writeBackup(book, at, secret))];
    // A readable spreadsheet beside a password-protected file would defeat the password.
    if (!secret) files.push(csvFile(`myledger-entries-${today()}`, entriesToCsv(book, book.entries.toSorted((a, b) => a.date.localeCompare(b.date)))));
    setReady({ files, at, changes: book.changesSinceBackup });
  }

  // The files are made before the tap, because a phone only opens its share
  // sheet when the tap leads to it directly.
  useEffect(() => {
    if (!protect) void run(() => prepare());
  }, [protect]);

  // A PC saves straight to its Downloads folder, which is where people look.
  const shares = ready && canShare(ready.files) && (to === "email" || isPhone);

  return (
    <>
      <label className="check">
        <input
          type="checkbox" checked={protect}
          onChange={(e) => { setProtect(e.target.checked); setReady(null); setPassword(""); setSaved(false); }}
        />
        <span>Protect it with a password</span>
      </label>
      {protect && !ready ? (
        <form onSubmit={onSubmit(() => prepare(password))}>
          <PasswordField value={password} onChange={setPassword} />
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
          {!protect && <p className="hint">Without a password, anyone who can open these files can read them.</p>}
          {to === "email" && <CopyAddress email={email} />}
          <p className="hint">
            {to === "file"
              ? shares
                ? "Next, choose Save to Files. To have it on your PC as well, pick an iCloud Drive folder that your PC also uses."
                : "The files go to this computer's Downloads folder."
              : shares
                ? "Next, choose Mail, paste your address and send."
                : "This browser cannot attach files by itself. Save them, then attach them to the email."}
            {" "}This takes a tap each time. Google Drive and a server do not.
          </p>
          <ErrorText>{error}</ErrorText>
          <button
            type="button" className="primary" disabled={!ready || busy}
            onClick={() => void run(async () => {
              const { files, at, changes } = ready!;
              const result = await sendFiles(files, `MyLedger backup ${today()}`, Boolean(shares));
              if (result === "cancelled") return;
              await update((b) => markBackedUp(b, at, changes));
              if (result === "saved" && to === "email") return setSaved(true);
              toast(result === "saved" ? "Backup files saved" : "Backup handed to your phone's share sheet");
              onClose();
            })}
          >
            {shares ? (to === "email" ? "Send backup" : "Save backup") : "Save backup files"}
          </button>
          {saved && (
            <a className="button secondary" href={mailtoUrl(email, `MyLedger backup ${today()}`, "Attach the MyLedger backup files you just saved.")}>
              Open the email
            </a>
          )}
        </>
      )}
    </>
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

/** The reminder on the first screen, shown only when something needs doing. */
export function BackupNotice({ onOpen }: { onOpen: () => void }) {
  const { book } = useBook();
  const { error } = useAutoBackup();
  const { backup, lastBackupAt, changesSinceBackup: waiting } = book;
  const recent = lastBackupAt && Date.now() - Date.parse(lastBackupAt) < 86_400_000;
  const automatic = isAutomatic(backup);
  if (!waiting || (automatic ? recent || !error : recent && backup.to !== "drive")) return null;
  const connect = backup.to === "drive" && !automatic;
  return (
    <section className="notice">
      <p>{waiting === 1 ? "1 change is" : `${waiting.toLocaleString(locale)} changes are`} only on this phone.</p>
      <button type="button" className="secondary" onClick={onOpen}>{connect ? "Connect Google Drive" : automatic ? "See why" : "Back up"}</button>
    </section>
  );
}
