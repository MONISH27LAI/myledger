import { useEffect, useState } from "react";
import { BookError, createBook, LIMITS, planBackup, type Book } from "../core/book";
import { formatDate } from "../core/dates";
import { currencyList, guessCurrency } from "../core/money";
import { PasswordNeededError, readBackup } from "../storage/backup";
import { readBackupName } from "../storage/destinations";
import { claimGoogleReturn, connectGoogle, googleReturnFor, listDriveBackups, readFromDrive, type DriveFile } from "../storage/google";
import { checkPin, createProfile, listProfiles, removeProfile, unlock, type ProfileInfo, type Session } from "../storage/profiles";
import { Icon } from "./icons";
import { OpeningBook, shouldOpen } from "./OpeningBook";
import { ErrorText, Field, PinField, useAction } from "./parts";
import { isInstalled, isIOS, isSecure, keepStorage } from "./platform";
import { locale } from "./store";

type OnOpen = (session: Session, book: Book) => void;
type View =
  | { name: "list" }
  | { name: "create" }
  | { name: "restore" }
  | { name: "unlock"; profile: ProfileInfo }
  | { name: "forgot"; profile: ProfileInfo };

export function Gate({ notice, onOpen }: { notice: string; onOpen: OnOpen }) {
  const [profiles, setProfiles] = useState<ProfileInfo[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View>(googleReturnFor() === "restore" ? { name: "restore" } : { name: "list" });
  const [useSafari, setUseSafari] = useState(false);
  const [opening, setOpening] = useState(() => view.name === "list" && shouldOpen());
  const refresh = () => listProfiles().then(setProfiles, () => setFailed(true));
  useEffect(() => {
    if (!isSecure) return;
    // Back from connecting Google Drive: only that person's PIN can finish it.
    void refresh();
    void listProfiles().then((all) => {
      const profile = all.find((p) => p.id === googleReturnFor());
      if (profile) setView({ name: "unlock", profile });
    }, () => {});
  }, []);
  const toList = () => {
    void refresh();
    setView({ name: "list" });
  };

  return (
    // Any tap ends the opening at once, so it never makes anyone wait.
    <div
      className={`gate${view.name === "list" ? " front" : ""}${opening ? " opening" : ""}`}
      onPointerDown={() => setOpening(false)}
    >
      <header className="brand">
        <OpeningBook opening={opening} onOpened={() => setOpening(false)} />
        <h1><span className="total">MyLedger</span></h1>
      </header>
      {!isSecure ? (
        <p className="card">Open MyLedger from its https:// address. Your phone only allows encrypted storage on secure pages.</p>
      ) : failed ? (
        <p className="card">This browser is not letting MyLedger store records. Turn off private browsing and open it again.</p>
      ) : !profiles ? null : isIOS && !isInstalled && !useSafari ? (
        <InstallFirst onSkip={() => setUseSafari(true)} hasProfiles={profiles.length > 0} />
      ) : view.name === "list" ? (
        <>
          {notice && <p className="card" role="status">{notice}</p>}
          {googleReturnFor() === "lost" && (
            <p className="card" role="status">
              Google Drive was not connected, because the sign-in took too long or came back to a different window. Open MyLedger from
              its own icon and connect again.
            </p>
          )}
          {profiles.length > 0 ? (
            <section className="card rows">
              <h2>Whose book?</h2>
              {profiles.map((p) => (
                <button key={p.id} type="button" className="row" onClick={() => setView({ name: "unlock", profile: p })}>
                  <span className="initial" aria-hidden="true">{[...p.name][0]?.toLocaleUpperCase()}</span>
                  <span className="grow title">{p.name}</span>
                  <Icon name="next" />
                </button>
              ))}
            </section>
          ) : (
            <p className="lead">
              Record what you spend and earn. See it by day, week, month or year, and keep a copy in your own Google Drive or email.
            </p>
          )}
          <button type="button" className={profiles.length ? "secondary" : "primary"} onClick={() => setView({ name: "create" })}>
            {profiles.length ? "Add another person" : "Create your account"}
          </button>
          <button type="button" className="quiet" onClick={() => setView({ name: "restore" })}>Restore from a backup</button>
        </>
      ) : view.name === "create" ? (
        <Create onOpen={onOpen} onBack={toList} />
      ) : view.name === "restore" ? (
        <Restore onOpen={onOpen} onBack={toList} />
      ) : view.name === "unlock" ? (
        <Unlock profile={view.profile} onOpen={onOpen} onBack={toList} onForgot={() => setView({ name: "forgot", profile: view.profile })} />
      ) : (
        <Forgot profile={view.profile} onBack={toList} onRestore={() => setView({ name: "restore" })} />
      )}
      {(view.name === "list" || view.name === "restore") && <a className="small-link" href="./privacy/">Privacy policy</a>}
    </div>
  );
}

function InstallFirst({ onSkip, hasProfiles }: { onSkip: () => void; hasProfiles: boolean }) {
  return (
    <section className="card">
      <h2>Add MyLedger to your Home Screen first</h2>
      <ol className="steps">
        <li><Icon name="share" /><span>Tap <b>Share</b>. If you do not see it, open Safari's page menu first.</span></li>
        <li><Icon name="addToHome" /><span>Choose <b>Add to Home Screen</b>. Leave <b>Open as Web App</b> on and tap <b>Add</b>.</span></li>
        <li><img src="./icon-192.png" alt="" width="24" height="24" /><span>Open MyLedger from its new icon and create your account there.</span></li>
      </ol>
      <p className="hint">
        An iPhone keeps Safari and Home Screen apps apart, so records made here in Safari will not appear in the
        installed app. Safari can also clear them if you do not visit for 7 days.
      </p>
      <button type="button" className="quiet" onClick={onSkip}>
        {hasProfiles ? "Open my account in Safari" : "Use it in Safari anyway"}
      </button>
    </section>
  );
}

function NewPin({ pin, again, onPin, onAgain }: Record<"pin" | "again", string> & Record<"onPin" | "onAgain", (v: string) => void>) {
  return (
    <>
      <PinField label="New PIN" isNew value={pin} onChange={onPin} hint="6 to 12 digits. It encrypts your records and nobody can reset it for you." />
      <PinField label="Repeat the PIN" isNew value={again} onChange={onAgain} />
    </>
  );
}

export function checkNewPin(pin: string, again: string): void {
  checkPin(pin);
  if (pin !== again) throw new BookError("The two PINs are different.");
}

function Create({ onOpen, onBack }: { onOpen: OnOpen; onBack: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [currency, setCurrency] = useState(() => guessCurrency(locale));
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const { busy, error, onSubmit } = useAction();
  const names = new Intl.DisplayNames(locale, { type: "currency" });

  return (
    <form
      className="card"
      onSubmit={onSubmit(async () => {
        const book = createBook({ name, email, currency });
        checkNewPin(pin, again);
        const session = await createProfile(pin, book);
        keepStorage();
        onOpen(session, book);
      })}
    >
      <h2>Create your account</h2>
      <Field label="Your name">
        {(id) => <input id={id} value={name} maxLength={LIMITS.name} autoComplete="given-name" required onChange={(e) => setName(e.target.value)} />}
      </Field>
      <Field label="Your email" hint="Your reports are addressed here. MyLedger does not send you anything by itself.">
        {(id) => <input id={id} type="email" value={email} autoComplete="email" autoCapitalize="none" required onChange={(e) => setEmail(e.target.value)} />}
      </Field>
      <Field label="Currency" hint="This cannot be changed later.">
        {(id) => (
          <select id={id} value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {currencyList().map((c) => <option key={c} value={c}>{c} · {names.of(c)}</option>)}
          </select>
        )}
      </Field>
      <NewPin pin={pin} again={again} onPin={setPin} onAgain={setAgain} />
      <ErrorText>{error}</ErrorText>
      <button className="primary" disabled={busy}>{busy ? "Creating…" : "Create account"}</button>
      <button type="button" className="quiet" onClick={onBack}>Back</button>
    </form>
  );
}

function Unlock({ profile, onOpen, onBack, onForgot }: { profile: ProfileInfo; onOpen: OnOpen; onBack: () => void; onForgot: () => void }) {
  const [pin, setPin] = useState("");
  const { busy, error, onSubmit } = useAction();
  return (
    <form
      className="card"
      onSubmit={onSubmit(async () => {
        try {
          const { session, book } = await unlock(profile.id, pin);
          onOpen(session, book);
        } catch (e) {
          setPin("");
          throw e;
        }
      })}
    >
      <h2>{profile.name}</h2>
      {googleReturnFor() === profile.id && <p>Enter your PIN to finish connecting Google Drive.</p>}
      <PinField label="PIN" value={pin} onChange={setPin} autoFocus />
      <ErrorText>{error}</ErrorText>
      <button className="primary" disabled={busy || !pin}>{busy ? "Opening…" : "Unlock"}</button>
      <div className="pair">
        <button type="button" className="quiet" onClick={onBack}>Back</button>
        <button type="button" className="quiet" onClick={onForgot}>Forgot PIN</button>
      </div>
    </form>
  );
}

function Forgot({ profile, onBack, onRestore }: { profile: ProfileInfo; onBack: () => void; onRestore: () => void }) {
  const [typed, setTyped] = useState("");
  const { busy, error, onSubmit } = useAction();
  return (
    <section className="card">
      <h2>Forgot your PIN</h2>
      <p>The PIN is the key to your records, so it cannot be reset. Your way back in is your last backup, in Google Drive or wherever you keep it.</p>
      <button type="button" className="primary" onClick={onRestore}>Restore from a backup</button>
      <form
        className="danger-zone"
        onSubmit={onSubmit(async () => {
          if (typed.trim() !== profile.name) throw new BookError("The name does not match.");
          await removeProfile(profile.id);
          onBack();
        })}
      >
        <Field label={`To remove the locked account, type ${profile.name}`} hint="Entries that are not in a backup are lost for good.">
          {(id) => <input id={id} value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} />}
        </Field>
        <ErrorText>{error}</ErrorText>
        <button className="danger" disabled={busy || !typed}>Remove from this phone</button>
      </form>
      <button type="button" className="quiet" onClick={onBack}>Back</button>
    </section>
  );
}

function backupTitle(file: string): string {
  const known = readBackupName(file);
  if (!known) return file;
  const month = formatDate(`${known.month}-01`, { month: "long", year: "numeric" }, locale);
  return known.person ? `${known.person}, ${month}` : month;
}

function Restore({ onOpen, onBack }: { onOpen: OnOpen; onBack: () => void }) {
  const [content, setContent] = useState("");
  const [locked, setLocked] = useState(false);
  const [password, setPassword] = useState("");
  const [book, setBook] = useState<Book | null>(null);
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [refreshToken, setRefreshToken] = useState("");
  const [found, setFound] = useState<DriveFile[] | null>(null);
  const { busy, error, run, onSubmit } = useAction();

  useEffect(() => {
    const connected = claimGoogleReturn("restore");
    if (!connected) return;
    void run(async () => {
      const token = await connected;
      setRefreshToken(token);
      setFound(await listDriveBackups(token));
    });
  }, []);

  async function open(text: string) {
    setContent(text);
    setLocked(false);
    // Kept only for the file it opens, because it goes on to lock later backups.
    setPassword("");
    await read(text);
  }

  async function read(text: string, secret?: string) {
    try {
      setBook(await readBackup(text, secret));
    } catch (e) {
      if (!(e instanceof PasswordNeededError)) throw e;
      setLocked(true);
    }
  }

  return (
    <form
      className="card"
      onSubmit={onSubmit(async () => {
        if (!book) return read(content, password);
        checkNewPin(pin, again);
        // Carry on backing up to the same Drive, still locked if this backup was.
        const mine = refreshToken
          ? planBackup(book, { drive: { refreshToken }, password: password || undefined })
          : book;
        const session = await createProfile(pin, mine);
        keepStorage();
        onOpen(session, mine);
      })}
    >
      <h2>Restore from a backup</h2>
      {book ? (
        <>
          <p>
            Found {book.settings.name}'s book with {book.entries.length.toLocaleString(locale)}{" "}
            {book.entries.length === 1 ? "entry" : "entries"}
            {book.lastBackupAt && `, backed up on ${new Date(book.lastBackupAt).toLocaleDateString(locale, { dateStyle: "medium" })}`}.
            Choose a PIN for it on this phone.
          </p>
          <NewPin pin={pin} again={again} onPin={setPin} onAgain={setAgain} />
        </>
      ) : (
        <>
          {found ? (
            found.length ? (
              <div className="rows">
                {found.map((f) => (
                  <button key={f.id} type="button" className="row" disabled={busy} onClick={() => void run(async () => open(await readFromDrive(refreshToken, f.id)))}>
                    <Icon name="cloud" />
                    <span className="grow">
                      <span className="title">{backupTitle(f.name)}</span>
                      <span className="details">Saved {new Date(f.modifiedTime).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}</span>
                    </span>
                    <Icon name="next" />
                  </button>
                ))}
              </div>
            ) : (
              <p>That Google Drive has no MyLedger backups. If you use another Google account, look there.</p>
            )
          ) : null}
          {!found?.length && (
            <button type="button" className="primary" disabled={busy} onClick={() => void run(() => connectGoogle("restore"))}>
              {busy ? "Looking…" : "Look in Google Drive"}
            </button>
          )}
          <Field label="Or choose a backup file" hint="It starts with myledger-backup, or daybook-backup if it is an older one. If it is in your email, save it from the message first.">
            {(id) => (
              <input
                id={id} type="file"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void run(async () => open(await file.text()));
                }}
              />
            )}
          </Field>
          {locked && (
            <Field label="Backup password">
              {(id) => <input id={id} type="password" value={password} autoComplete="off" autoFocus onChange={(e) => setPassword(e.target.value)} />}
            </Field>
          )}
        </>
      )}
      <ErrorText>{error}</ErrorText>
      {book ? (
        <button className="primary" disabled={busy}>{busy ? "Restoring…" : "Restore"}</button>
      ) : locked ? (
        <button className="primary" disabled={busy || !password}>{busy ? "Opening…" : "Open backup"}</button>
      ) : null}
      <button type="button" className="quiet" onClick={onBack}>Back</button>
    </form>
  );
}
