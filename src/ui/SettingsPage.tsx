import { useState } from "react";
import { BookError, isAutomatic, LIMITS, removeCategory, saveCategory, saveSettings, type Category, type CategoryKind } from "../core/book";
import { formatDate } from "../core/dates";
import { unlock } from "../storage/profiles";
import { useAutoBackup } from "./AutoBackup";
import { BackupSheet, placeLabel } from "./BackupSheet";
import { checkNewPin } from "./Gate";
import { categoryIcon, Icon, Tile, type IconName } from "./icons";
import { InstallButton } from "./InstallButton";
import { Choice, Cover, ErrorText, Field, PinField, Sheet, useAction } from "./parts";
import { DEVICE, shareApp } from "./platform";
import { locale, useBook } from "./store";

type Panel = "backup" | "details" | "categories" | "pin" | "remove";

const MONTHS = Array.from({ length: 12 }, (_, i) => ({
  value: i + 1,
  label: formatDate(`2026-${String(i + 1).padStart(2, "0")}-01`, { month: "long" }, locale),
}));

const list = (names: string[]) => new Intl.ListFormat("en", { type: "conjunction" }).format(names);

export function SettingsPage() {
  const { book, update, lock, toast } = useBook();
  const { settings } = book;
  const [panel, setPanel] = useState<Panel | null>(null);
  const { error, run } = useAction();
  // Takes the value, not the event: by the time a save runs, the box shows the old choice again.
  const change = (to: Parameters<typeof saveSettings>[1]) => void run(() => update((b) => saveSettings(b, to)));
  const close = () => setPanel(null);
  const link = (id: Panel, icon: IconName, title: string, details: string) => (
    <button type="button" className="row" onClick={() => setPanel(id)}>
      <Tile icon={icon} />
      <span className="grow"><span className="title">{title}</span><span className="details">{details}</span></span>
      <Icon name="next" />
    </button>
  );
  const auto = useAutoBackup();
  const waiting = book.changesSinceBackup;
  const automatic = isAutomatic(book.backup);
  const { to } = book.backup;
  const news = waiting ? `${waiting} new ${waiting === 1 ? "change" : "changes"}` : "Nothing new";
  const backupState = to === "drive"
    ? !automatic
      ? "Google Drive is not connected yet"
      : auto.lockedBy
        ? `${auto.lockedBy} needs its password entered here`
        : `Google Drive, by itself. ${waiting ? `${news} waiting` : auto.others.length ? `Up to date with ${list(auto.others.map((d) => d.name))}` : "Everything is backed up"}`
    : automatic
    ? `My server, by itself. ${auto.busy ? "Backing up…" : waiting ? `${news} waiting` : "Everything is backed up"}`
    : !to
      ? "Choose where your backups go"
      : to === "server"
        ? "Your server is not connected yet"
        : `${placeLabel(to)}. ${book.lastBackupAt ? `${news} since the last one` : "Never made"}`;

  return (
    <>
      <Cover title="Settings" />
      <div className="split even">
        <div>
          <div className="card rows">
            {link("backup", "cloud", "Backup and sync", backupState)}
            {link("details", "person", "Name and email", `${settings.name}, ${settings.email}`)}
            {link("categories", "tag", "Categories", "Add, rename or hide")}
            {link("pin", "lock", "Change PIN", "Used to unlock and encrypt your records")}
          </div>
          <InstallButton look="secondary wide" />
          <button type="button" className="secondary wide" onClick={() => void shareApp().then(
            (how) => how === "copied" && toast("Address copied. Paste it to a friend"),
            () => toast("The address could not be copied"),
          )}>
            <Icon name="share" />Share MyLedger with a friend
          </button>
        </div>
        <div>
          <div className="card">
            <Field label="Week starts on">
              {(id) => (
                <select id={id} value={settings.weekStart} onChange={(e) => change({ weekStart: Number(e.target.value) })}>
                  <option value={1}>Monday</option><option value={0}>Sunday</option><option value={6}>Saturday</option>
                </select>
              )}
            </Field>
            <Field label="Year starts in" hint="Choose April for an April to March financial year.">
              {(id) => (
                <select id={id} value={settings.yearStartMonth} onChange={(e) => change({ yearStartMonth: Number(e.target.value) })}>
                  {MONTHS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              )}
            </Field>
            <Field label="Lock when not used for">
              {(id) => (
                <select id={id} value={settings.autoLockMinutes} onChange={(e) => change({ autoLockMinutes: Number(e.target.value) })}>
                  <option value={1}>1 minute</option><option value={5}>5 minutes</option><option value={15}>15 minutes</option>
                </select>
              )}
            </Field>
            <ErrorText>{error}</ErrorText>
          </div>
          <button type="button" className="secondary wide" onClick={lock}>Lock now</button>
          <p className="hint">
            To use the same records on your phone and computer, choose Google Drive in Backup and sync, then open MyLedger on the other
            one and choose Use my account from another device. To let someone else use this {DEVICE}, lock the app and choose Add another
            person.
          </p>
          <button type="button" className="quiet danger-text" onClick={() => setPanel("remove")}>Remove my account from this {DEVICE}</button>
          <p className="hint">
            MyLedger is free, open source software under the MIT licence, with no adverts and no tracking. Your records are encrypted on
            this {DEVICE}. They leave it only for the backup place you choose, or when you send them.{" "}
            <a href="./privacy/">Privacy policy</a>
          </p>
        </div>
      </div>

      {panel === "backup" && <BackupSheet onClose={close} />}
      {panel === "details" && <Details onClose={close} />}
      {panel === "categories" && <Categories onClose={close} />}
      {panel === "pin" && <ChangePin onClose={close} />}
      {panel === "remove" && <Remove onClose={close} />}
    </>
  );
}

function Details({ onClose }: { onClose: () => void }) {
  const { book, update, toast } = useBook();
  const [name, setName] = useState(book.settings.name);
  const [email, setEmail] = useState(book.settings.email);
  const { busy, error, onSubmit } = useAction();
  return (
    <Sheet title="Name and email" onClose={onClose}>
      <form onSubmit={onSubmit(async () => {
        await update((b) => saveSettings(b, { name, email }));
        toast("Details saved");
        onClose();
      })}>
        <Field label="Your name">
          {(id) => <input id={id} value={name} maxLength={LIMITS.name} required onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label="Your email">
          {(id) => <input id={id} type="email" autoCapitalize="none" value={email} required onChange={(e) => setEmail(e.target.value)} />}
        </Field>
        <ErrorText>{error}</ErrorText>
        <button className="primary" disabled={busy}>Save</button>
      </form>
    </Sheet>
  );
}

function Categories({ onClose }: { onClose: () => void }) {
  const { book, update } = useBook();
  const [kind, setKind] = useState<CategoryKind>("expense");
  const [editing, setEditing] = useState<Category | null>(null);
  const [name, setName] = useState("");
  const { busy, error, run, onSubmit } = useAction();
  const items = book.categories.filter((c) => c.kind === kind);
  const reset = () => {
    setEditing(null);
    setName("");
  };
  const used = editing && book.entries.some((e) => e.categoryId === editing.id);
  return (
    <Sheet title="Categories" onClose={onClose}>
      <Choice
        look="segments" label="Kind" value={kind}
        options={[{ value: "expense", label: "Expense" }, { value: "income", label: "Income" }]}
        onChange={(k) => { setKind(k); reset(); }}
      />
      <form onSubmit={onSubmit(async () => {
        await update((b) => saveCategory(b, { name, kind }, editing?.id));
        reset();
      })}>
        <Field label={editing ? `Rename ${editing.name}` : `New ${kind} category`}>
          {(id) => <input id={id} value={name} maxLength={LIMITS.name} required onChange={(e) => setName(e.target.value)} />}
        </Field>
        <ErrorText>{error}</ErrorText>
        <button className="primary" disabled={busy}>{!editing ? "Add category" : editing.archived ? "Save and show again" : "Save name"}</button>
        {editing && (
          <div className="pair">
            <button type="button" className="quiet" onClick={reset}>Cancel</button>
            {!editing.archived && (
              <button type="button" className="quiet danger-text" disabled={busy} onClick={() => void run(async () => {
                await update((b) => removeCategory(b, editing.id));
                reset();
              })}>
                {used ? "Hide from new entries" : "Delete"}
              </button>
            )}
          </div>
        )}
      </form>
      <div className="rows">
        {items.map((c) => (
          <button key={c.id} type="button" className="row" onClick={() => { setEditing(c); setName(c.name); }}>
            <Tile icon={categoryIcon(c.name)} name={c.name} look={c.kind} />
            <span className="grow">{c.name}</span>
            <span className="details">{c.archived ? "Hidden" : "Edit"}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}

function ChangePin({ onClose }: { onClose: () => void }) {
  const { profileId, setPin, toast } = useBook();
  const [old, setOld] = useState("");
  const [pin, setNew] = useState("");
  const [again, setAgain] = useState("");
  const { busy, error, onSubmit } = useAction();
  return (
    <Sheet title="Change PIN" onClose={onClose}>
      <form onSubmit={onSubmit(async () => {
        checkNewPin(pin, again);
        await unlock(profileId, old);
        await setPin(pin);
        toast("PIN changed");
        onClose();
      })}>
        <PinField label="Current PIN" value={old} onChange={setOld} />
        <PinField label="New PIN" isNew value={pin} onChange={setNew} hint="6 to 12 digits" />
        <PinField label="Repeat the new PIN" isNew value={again} onChange={setAgain} />
        <ErrorText>{error}</ErrorText>
        <button className="primary" disabled={busy}>{busy ? "Changing…" : "Change PIN"}</button>
      </form>
    </Sheet>
  );
}

function Remove({ onClose }: { onClose: () => void }) {
  const { book, profileId, remove } = useBook();
  const [pin, setPin] = useState("");
  const { busy, error, onSubmit } = useAction();
  return (
    <Sheet title="Remove my account" onClose={onClose}>
      <form onSubmit={onSubmit(async () => {
        if (!pin) throw new BookError("Enter your PIN.");
        await unlock(profileId, pin);
        await remove();
      })}>
        <p>
          This deletes {book.entries.length === 1 ? "1 entry" : `${book.entries.length.toLocaleString(locale)} entries`} from this {DEVICE} for good.{" "}
          {book.changesSinceBackup > 0
            ? `${book.changesSinceBackup === 1 ? "1 change is" : `${book.changesSinceBackup.toLocaleString(locale)} changes are`} not in any backup, so back up first if you want to keep your records.`
            : "Your backups are not touched."}
          {book.backup.drive && " Your other devices keep their records."}
        </p>
        <PinField label="Your PIN" value={pin} onChange={setPin} />
        <ErrorText>{error}</ErrorText>
        <button className="danger" disabled={busy}>Delete from this {DEVICE}</button>
      </form>
    </Sheet>
  );
}
