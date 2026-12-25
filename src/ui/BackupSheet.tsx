import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { isAutomatic, markBackedUp, planBackup, type BackupPlace } from "../core/book";
import { today } from "../core/dates";
import { entriesToCsv, mailtoUrl } from "../core/export";
import { writeBackup } from "../storage/backup";
import { checkServer } from "../storage/destinations";
import { connectGoogle } from "../storage/google";
import { useAutoBackup } from "./AutoBackup";
import { Icon, type IconName } from "./icons";
import { Choice, ErrorText, Field, Sheet, useAction } from "./parts";
import { backupFile, canChooseFolder, canShare, csvFile, DEVICE, isIOS, isPhone, saveFiles, sendFiles } from "./platform";
import { locale, useBook } from "./store";

const PLACES: { value: BackupPlace; label: string; icon: IconName }[] = [
  { value: "drive", label: "Google Drive", icon: "cloud" },
  { value: "file", label: "Phone, PC or cloud drive", icon: "device" },
  { value: "server", label: "My server", icon: "server" },
  { value: "email", label: "Email", icon: "mail" },
];

export const placeLabel = (to: BackupPlace) => PLACES.find((p) => p.value === to)!.label;

const PLACE_HINTS: Record<BackupPlace, string> = {
  drive: "Your own Google Drive. Backups happen by themselves, and your phone and computer keep each other up to date. You connect it after this.",
  file: isIOS
    ? `You pick the folder: this ${DEVICE}, iCloud Drive, or another app in Files such as Google Drive. It takes a tap each time.`
    : "You save the file and keep it where you like. It takes a tap each time.",
  server: "For people who run their own server. Backups then happen by themselves. You connect it after this.",
  email: "You send it to your own address. It takes a tap each time.",
};

/** Starts with nothing chosen, because where records go is each person's own decision. */
export function PlaceChoice({ value, onChange }: { value: BackupPlace | undefined; onChange: (to: BackupPlace) => void }) {
  return <Choice label="Keep backups in" value={value} options={PLACES} onChange={onChange} />;
}

export function PlaceHint({ to }: { to: BackupPlace | undefined }) {
  return <p className="hint">{to ? PLACE_HINTS[to] : "Choose one. You can change it at any time in Settings."}</p>;
}

const lastBackup = (at: string | null) =>
  at ? `Last made ${new Date(at).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}` : "Never made";

export function BackupSheet({ onClose }: { onClose: () => void }) {
  const { book, update } = useBook();
  const { to } = book.backup;
  const { error, run } = useAction();
  return (
    <Sheet title="Backup and sync" onClose={onClose}>
      <p>
        A backup holds every entry, account and category. It can bring everything back if you lose this {DEVICE} or forget your PIN.
      </p>
      <PlaceChoice value={to} onChange={(place) => void run(() => update((b) => planBackup(b, { to: place })))} />
      <ErrorText>{error}</ErrorText>
      {to === "drive" ? <Drive /> : to === "server" ? <Server /> : to ? <SendFiles key={to} to={to} onClose={onClose} /> : <PlaceHint to={to} />}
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
        <InStep />
        <Automatic />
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
        Connect once. MyLedger then backs up to your own Google Drive by itself, and your phone and computer keep each other up to
        date through it. It can see only the files it makes there, nothing else in your Drive. <a href="./privacy/">Privacy policy</a>
      </p>
      <ErrorText>{error || auto.error}</ErrorText>
      <button type="button" className="primary" disabled={busy || auto.busy} onClick={() => void run(() => connectGoogle(profileId))}>
        {busy ? "Opening Google…" : auto.busy ? "Connecting…" : "Connect Google Drive"}
      </button>
      <p className="hint">Google opens to ask for your permission. When you come back, enter your PIN to finish.</p>
    </>
  );
}

const when = (at: string) => {
  const date = new Date(at);
  return date.toDateString() === new Date().toDateString()
    ? `today at ${date.toLocaleTimeString(locale, { timeStyle: "short" })}`
    : `on ${date.toLocaleDateString(locale, { dateStyle: "medium" })}`;
};

/** Which of the person's other devices share this ledger, and what stops them if something does. */
function InStep() {
  const { update } = useBook();
  const { others, lockedBy, checkedAt } = useAutoBackup();
  const [password, setPassword] = useState("");
  const { busy, error, onSubmit } = useAction();
  return (
    <>
      <p>
        MyLedger saves to your Google Drive right after every change, and looks there every few seconds for changes from your other
        devices. It does this whenever it is open and online.
      </p>
      {others.length > 0 ? (
        <div>
          <h3>Your other devices</h3>
          <ul className="devices">
            {others.map((d) => (
              <li key={d.name}><span>{d.name}</span><span className="hint">Last change {when(d.at)}</span></li>
            ))}
          </ul>
        </div>
      ) : checkedAt && (
        <p className="hint">
          To use this ledger on another device, open MyLedger there and choose <b>Use my account from another device</b>.
        </p>
      )}
      {lockedBy && (
        <form className="card" onSubmit={onSubmit(async () => {
          await update((b) => planBackup(b, { password }));
          setPassword("");
        })}>
          <p>
            <strong>{lockedBy} protects its copy with a password.</strong> Enter it here so the two can share changes. If you no longer
            use that device, delete its file from the MyLedger folder in your Google Drive instead.
          </p>
          <PasswordField value={password} onChange={setPassword} />
          <ErrorText>{error}</ErrorText>
          <button className="secondary" disabled={busy}>Use this password</button>
        </form>
      )}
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
        <p>MyLedger backs up by itself to {new URL(server.url).host}, right after every change, whenever it is open and online.</p>
        <Automatic />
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
function Automatic() {
  const { book, update } = useBook();
  const { error, lockedBy, backUpNow } = useAutoBackup();
  const now = useAction();
  const [choosing, setChoosing] = useState(false);
  const [password, setPassword] = useState("");
  const action = useAction();
  const waiting = book.changesSinceBackup;
  const locked = Boolean(book.backup.password);
  const drive = book.backup.to === "drive";
  return (
    <>
      <p className="status" role="status">
        {now.busy ? (drive ? "Checking…" : "Backing up…") : waiting ? `${waiting === 1 ? "1 change" : `${waiting.toLocaleString(locale)} changes`} waiting` : "Everything is backed up"}
        <span className="hint">{drive ? <Checked /> : lastBackup(book.lastBackupAt)}</span>
      </p>
      {error && <ErrorText>{`${error} MyLedger will keep trying.`}</ErrorText>}
      <button type="button" className="primary" disabled={now.busy} onClick={() => void now.run(backUpNow)}>
        {drive ? "Sync now" : "Back up now"}
      </button>
      <label className="check">
        <input
          type="checkbox" checked={locked || choosing}
          onChange={(e) => {
            setPassword("");
            setChoosing(e.target.checked);
            if (locked) void action.run(() => update((b) => planBackup(b, { password: undefined })));
          }}
        />
        <span>{drive ? "Lock this device's copy with a password" : "Protect backups with a password"}</span>
      </label>
      {choosing && !locked && !lockedBy && (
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
        {drive
          ? locked
            ? "Your other devices need the same password. Older versions that Google Drive keeps for a while may open without it."
            : "Without a password, anyone who can open your Google Drive can read your records. If you set one, enter it on your other devices too."
          : locked
            ? "This month's backup needs your password to open. Months saved before you set it may not."
            : "Without a password, anyone who can open that place can read your backups."}
      </p>
    </>
  );
}

function Checked() {
  const { checkedAt } = useAutoBackup();
  return checkedAt ? `Last checked ${when(checkedAt)}` : "Not checked yet";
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
                ? isIOS
                  ? `Next, choose Save to Files and pick the folder: this ${DEVICE}, iCloud Drive, or another app such as Google Drive if you use it.`
                  : "Next, choose the app or folder to keep them in."
                : canChooseFolder
                  ? "Next, choose the folder for each file."
                  : "The files go to this computer's Downloads folder."
              : shares
                ? "Next, choose Mail, paste your address and send."
                : "This browser cannot attach files by itself. Save them, then attach them to the email."}
            {" "}This takes a tap each time. Google Drive and a server of your own work without one.
          </p>
          <ErrorText>{error}</ErrorText>
          <button
            type="button" className="primary" disabled={!ready || busy}
            onClick={() => void run(async () => {
              const { files, at, changes } = ready!;
              const result = shares || to === "email"
                ? await sendFiles(files, `MyLedger backup ${today()}`, Boolean(shares))
                : await saveFiles(files);
              if (result === "cancelled") return;
              await update((b) => markBackedUp(b, at, changes));
              if (result === "saved" && to === "email") return setSaved(true);
              toast(result === "saved" ? "Backup files saved" : `Backup handed to your ${DEVICE}'s share sheet`);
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

const online = {
  get: () => navigator.onLine,
  subscribe(changed: () => void) {
    addEventListener("online", changed);
    addEventListener("offline", changed);
    return () => {
      removeEventListener("online", changed);
      removeEventListener("offline", changed);
    };
  },
};

/** Under the balance: whether the latest change has left this device yet. Only for places that need no tap. */
export function SyncLine() {
  const { book } = useBook();
  const { error, lockedBy } = useAutoBackup();
  const isOnline = useSyncExternalStore(online.subscribe, online.get);
  if (!isAutomatic(book.backup) || lockedBy) return null;
  const [done, doing, verb] = book.backup.to === "drive"
    ? ["All changes synced", "Syncing…", "sync"]
    : ["All changes backed up", "Backing up…", "back up"];
  return (
    <p className="sync-line">
      <Icon name="cloud" />
      {!book.changesSinceBackup ? done : !isOnline ? `Will ${verb} when you are online` : error ? `Could not ${verb} yet. Trying again` : doing}
    </p>
  );
}

/** The reminder on the first screen, shown only when something needs doing. */
export function BackupNotice({ onOpen }: { onOpen: () => void }) {
  const { book } = useBook();
  const { error, lockedBy, busy } = useAutoBackup();
  const { backup, lastBackupAt, changesSinceBackup: waiting } = book;
  if (lockedBy) {
    return (
      <Notice title={`${lockedBy} is protected by a password`} button="Enter it" onOpen={onOpen}>
        Changes are not shared between your devices until you enter the same password here.
      </Notice>
    );
  }
  if (backup.to === "drive" && !backup.drive) {
    // Just back from Google: it is being connected, so there is nothing to ask for.
    return busy ? null : (
      <Notice title="Google Drive is not connected" button="Connect" onOpen={onOpen}>
        {error || "Connect it once, and your records are backed up and shared with your other devices by themselves."}
      </Notice>
    );
  }
  const recent = lastBackupAt && Date.now() - Date.parse(lastBackupAt) < 86_400_000;
  const automatic = isAutomatic(backup);
  const connect = backup.to === "server" && !automatic;
  if (!waiting || (automatic ? recent || !error : recent && backup.to && !connect)) return null;
  return (
    <Notice
      title={`${waiting === 1 ? "1 change is" : `${waiting.toLocaleString(locale)} changes are`} not backed up yet`}
      button={!backup.to ? "Choose where to back up" : connect ? "Connect your server" : automatic ? "See why" : "Back up"}
      onOpen={onOpen}
    >
      Saved on this {DEVICE}, but if you lose it or forget your PIN, {waiting === 1 ? "that change is" : "those changes are"} gone.
    </Notice>
  );
}

function Notice({ title, button, onOpen, children }: { title: string; button: string; onOpen: () => void; children: ReactNode }) {
  return (
    <section className="notice">
      <p><strong>{title}</strong><span className="hint">{children}</span></p>
      <button type="button" className="secondary" onClick={onOpen}>{button}</button>
    </section>
  );
}
