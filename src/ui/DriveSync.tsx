import { useEffect, useState } from "react";
import { BookError, planBackup, type Book } from "../core/book";
import { PasswordNeededError } from "../storage/backup";
import { claimGoogleReturn, connectGoogle } from "../storage/google";
import { listDriveBooks, openDriveBook, type DriveBook } from "../storage/sync";
import { useAutoBackup } from "./AutoBackup";
import { Icon } from "./icons";
import { ErrorText, Field, Sheet, useAction } from "./parts";
import { DEVICE } from "./platform";
import { locale, useBook } from "./store";

const describe = ({ copies }: DriveBook) =>
  `${new Intl.ListFormat("en").format([...new Set(copies.map((c) => c.appProperties.on))])}, last changed ${new Date(
    copies[0]!.modifiedTime,
  ).toLocaleDateString(locale, { dateStyle: "medium" })}`;

function Books({ books, disabled, onPick }: { books: DriveBook[]; disabled: boolean; onPick: (book: DriveBook) => void }) {
  return (
    <div className="rows">
      {books.map((b) => (
        <button key={b.id} type="button" className="row" disabled={disabled} onClick={() => onPick(b)}>
          <span className="initial" aria-hidden="true">{[...b.person][0]?.toLocaleUpperCase()}</span>
          <span className="grow"><span className="title">{b.person}</span><span className="details">{describe(b)}</span></span>
          <Icon name="next" />
        </button>
      ))}
    </div>
  );
}

function CopyPassword({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <Field label="Password for these records" hint="The one you set under Backup and sync on your other device. It is not your PIN.">
      {(id) => <input id={id} type="password" value={value} autoComplete="off" autoFocus onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

/** The first steps on a second device: sign in to Google, then pick the person. */
export function FindInDrive({ onFound }: { onFound: (book: Book) => void }) {
  const [token, setToken] = useState("");
  const [books, setBooks] = useState<DriveBook[] | null>(null);
  const [locked, setLocked] = useState<DriveBook | null>(null);
  const [password, setPassword] = useState("");
  const { busy, error, run } = useAction();

  const look = async (refreshToken: string) => setBooks(await listDriveBooks(refreshToken));
  useEffect(() => {
    const connected = claimGoogleReturn("join");
    if (!connected) return;
    void run(async () => {
      const refreshToken = await connected;
      setToken(refreshToken);
      await look(refreshToken);
    });
  }, []);

  const open = (found: DriveBook, secret?: string) => run(async () => {
    try {
      const book = await openDriveBook(token, found, secret);
      onFound(planBackup(book, { to: "drive", drive: { refreshToken: token }, password: secret }));
    } catch (e) {
      if (!(e instanceof PasswordNeededError)) throw e;
      setLocked(found);
    }
  });
  const signIn = () => void run(() => connectGoogle("join"));

  if (locked) {
    return (
      <>
        <p>{locked.person}'s records are protected by a password.</p>
        <CopyPassword value={password} onChange={setPassword} />
        <ErrorText>{error}</ErrorText>
        <button type="button" className="primary" disabled={busy || !password} onClick={() => void open(locked, password)}>
          {busy ? "Opening…" : "Open"}
        </button>
      </>
    );
  }
  if (books?.length) {
    return (
      <>
        <p>Whose records do you want on this {DEVICE}?</p>
        <Books books={books} disabled={busy} onPick={(b) => void open(b)} />
        <ErrorText>{error}</ErrorText>
        <button type="button" className="quiet" disabled={busy} onClick={signIn}>Look in another Google account</button>
      </>
    );
  }
  return (
    <>
      {books ? (
        <p>
          There are no MyLedger records in that Google Drive yet. On your other device, open <b>Settings</b>, then{" "}
          <b>Backup and sync</b>, choose Google Drive and connect it. Then look again.
        </p>
      ) : (
        <p>
          Sign in to the Google account that your other device uses for <b>Backup and sync</b>. Your phone and computer then keep each
          other up to date, through your own Google Drive.
        </p>
      )}
      <ErrorText>{error}</ErrorText>
      <button type="button" className="primary" disabled={busy} onClick={books ? () => void run(() => look(token)) : signIn}>
        {busy ? "Looking…" : books ? "Look again" : "Continue with Google"}
      </button>
      {books && <button type="button" className="quiet" disabled={busy} onClick={signIn}>Use another Google account</button>}
    </>
  );
}

/** Shown when a Drive that was just connected already holds other books. */
export function DriveFound() {
  const { found, leave } = useAutoBackup();
  return found && <Found books={found} onClose={leave} />;
}

function Found({ books, onClose }: { books: DriveBook[]; onClose: () => void }) {
  const { book } = useBook();
  const { settle } = useAutoBackup();
  const [picked, setPicked] = useState<DriveBook | null>(null);
  const [locked, setLocked] = useState(false);
  const [password, setPassword] = useState("");
  const { busy, error, run, onSubmit } = useAction();
  const unpick = () => {
    setPicked(null);
    setLocked(false);
    setPassword("");
  };
  return (
    <Sheet title="Already in this Google Drive" onClose={onClose}>
      {picked ? (
        <form onSubmit={onSubmit(async () => {
          try {
            await settle(picked, password || undefined);
          } catch (e) {
            if (!(e instanceof PasswordNeededError)) throw e;
            setLocked(true);
            throw new BookError("These records are protected by a password.");
          }
        })}>
          <p>
            <strong>Combine {book.settings.name}'s records here with {picked.person}'s in Google Drive?</strong> Every entry from both is
            kept. Accounts with the same name become one, with the opening balance from Google Drive. This cannot be undone, so choose it
            only if both are yours.
          </p>
          {locked && <CopyPassword value={password} onChange={setPassword} />}
          <ErrorText>{error}</ErrorText>
          <button className="primary" disabled={busy || (locked && !password)}>{busy ? "Combining…" : "Combine them"}</button>
          <button type="button" className="quiet" disabled={busy} onClick={unpick}>Back</button>
        </form>
      ) : (
        <>
          <p>This Google Drive already holds these records. If they are yours, choose them, and every device shows the same ledger.</p>
          <Books books={books} disabled={busy} onPick={setPicked} />
          <ErrorText>{error}</ErrorText>
          <button type="button" className="secondary" disabled={busy} onClick={() => void run(() => settle("apart"))}>
            Keep {book.settings.name}'s records separate
          </button>
          <p className="hint">Two people can use one Google Drive. Separate records are never mixed.</p>
        </>
      )}
    </Sheet>
  );
}
