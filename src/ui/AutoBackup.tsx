import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BookError, isAutomatic, markBackedUp, planBackup, type Book } from "../core/book";
import { joinBooks } from "../core/merge";
import { sendBackup } from "../storage/destinations";
import { AccessEndedError, claimGoogleReturn } from "../storage/google";
import { forgetCopies, listDriveBooks, openDriveBook, syncBook, type DriveBook, type OtherDevice } from "../storage/sync";
import { DEVICE_NAME } from "./platform";
import { useBook } from "./store";

/** Every change goes out at once. This only lets the screen settle first. */
const SOON_MS = 300;
const RETRY_MS = 60_000;
const SLOWEST_RETRY_MS = 15 * 60_000;
/** How often an open app looks for changes from the person's other devices */
const LOOK_MS = 10_000;

/** Rounds take turns, even across a lock, so an older copy can never land on top of a newer one. */
let finishing: Promise<void> = Promise.resolve();

interface AutoBackupState {
  busy: boolean;
  /** Why the last try failed, or empty */
  error: string;
  /** A device whose copy has a password that is needed here too, or empty */
  lockedBy: string;
  others: OtherDevice[];
  /** When the other devices were last checked, as an ISO time */
  checkedAt: string;
  /** Books already in a Drive that was just connected, waiting for the person to choose */
  found: DriveBook[] | null;
  backUpNow(): Promise<void>;
  /** Combines this book with one that was found, or keeps it apart from them all. */
  settle(choice: DriveBook | "apart", password?: string): Promise<void>;
  /** Leaves Google Drive unconnected. */
  leave(): void;
}

const nothing = async () => {};
const Context = createContext<AutoBackupState>({
  busy: false, error: "", lockedBy: "", others: [], checkedAt: "", found: null, backUpNow: nothing, settle: nothing, leave: () => {},
});
export const useAutoBackup = () => useContext(Context);

/**
 * Backs up by itself while the app is open, and with Google Drive also takes in what
 * the person's other devices saved. A phone does not let a web app work while it is closed.
 */
export function AutoBackup({ children }: { children: ReactNode }) {
  const { book, profileId, update, toast } = useBook();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState({ times: 0, error: "", to: book.backup.to });
  const [seen, setSeen] = useState({ lockedBy: "", others: [] as OtherDevice[], checkedAt: "" });
  const [offer, setOffer] = useState<{ refreshToken: string; books: DriveBook[] } | null>(null);
  const latest = useRef({ book, update, toast });
  latest.current = { book, update, toast };
  const running = useRef<Promise<void> | null>(null);
  const retryAt = useRef(0);
  const open = useRef(true);

  const backUpNow = useCallback(() => {
    running.current ??= finishing = finishing.catch(() => {}).then(async () => {
      const { book: from, update: save, toast: say } = latest.current;
      const { to } = from.backup;
      setBusy(true);
      try {
        let error = "";
        if (to === "drive") {
          const { received, lockedBy, others, problem } = await syncBook(from, save, DEVICE_NAME);
          setSeen({ lockedBy, others, checkedAt: new Date().toISOString() });
          error = problem;
          if (received) say("Updated from your other device");
        } else {
          const at = new Date().toISOString();
          await sendBackup(from, profileId, at);
          // If the place was changed meanwhile, the new one still needs its own backup.
          await save((b) => (b.backup === from.backup ? markBackedUp(b, at, from.changesSinceBackup) : b));
        }
        setFailed({ times: 0, error, to });
        retryAt.current = 0;
      } catch (e) {
        if (!(e instanceof BookError)) console.error(e);
        const error = e instanceof BookError ? e.message : "The backup did not work.";
        setFailed((f) => ({ times: f.times + 1, error, to }));
        retryAt.current = Date.now() + RETRY_MS;
        if (e instanceof AccessEndedError) {
          await save((b) => (b.backup === from.backup ? planBackup(b, { drive: undefined }) : b));
        }
      } finally {
        running.current = null;
        setBusy(false);
        if (!open.current) forgetCopies();
      }
    });
    return running.current;
  }, [profileId]);

  const automatic = isAutomatic(book.backup);
  // Without the other device's password nothing may be saved, so trying again is no use.
  const waiting = automatic && (!seen.lockedBy || book.backup.password) ? book.changesSinceBackup : 0;
  useEffect(() => {
    if (!waiting || busy) return;
    const go = () => void backUpNow();
    const delay = failed.times ? Math.min(RETRY_MS * 2 ** (failed.times - 1), SLOWEST_RETRY_MS) : SOON_MS;
    const timer = setTimeout(go, delay);
    // Put away with a change unsent: this may be the last chance for a while.
    const leaving = () => document.hidden && go();
    addEventListener("online", go);
    document.addEventListener("visibilitychange", leaving);
    return () => {
      clearTimeout(timer);
      removeEventListener("online", go);
      document.removeEventListener("visibilitychange", leaving);
    };
  }, [waiting, busy, failed.times, book.backup, backUpNow]);

  const syncing = automatic && book.backup.to === "drive";
  useEffect(() => {
    if (!syncing) return;
    const look = () => {
      if (!document.hidden && navigator.onLine) void backUpNow();
    };
    look();
    const timer = setInterval(() => Date.now() > retryAt.current && look(), LOOK_MS);
    document.addEventListener("visibilitychange", look);
    addEventListener("online", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
      removeEventListener("online", look);
    };
  }, [syncing, book.backup, backUpNow]);

  // Locking the app must leave nothing readable behind, but a change made just before it still goes out.
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      const { book: last } = latest.current;
      if (!isAutomatic(last.backup) || !last.changesSinceBackup) return forgetCopies();
      // A round under way may have started before the last change, so it needs one of its own.
      running.current = null;
      void backUpNow();
    };
  }, [backUpNow]);

  const connect = useCallback(async (refreshToken: string, change: (book: Book) => Book = (b) => b, password?: string) => {
    await latest.current.update((b) => planBackup(change(b), { to: "drive", drive: { refreshToken }, ...(password && { password }) }));
    setOffer(null);
    latest.current.toast("Google Drive connected");
  }, []);

  useEffect(() => {
    const connected = claimGoogleReturn(profileId);
    if (!connected) return;
    void (async () => {
      setBusy(true);
      try {
        const refreshToken = await connected;
        const books = await listDriveBooks(refreshToken);
        if (!books.length || books.some((b) => b.id === latest.current.book.id)) await connect(refreshToken);
        else setOffer({ refreshToken, books });
      } catch (e) {
        if (!(e instanceof BookError)) console.error(e);
        setFailed({ times: 1, error: e instanceof BookError ? e.message : "Google Drive could not be connected.", to: "drive" });
      } finally {
        setBusy(false);
      }
    })();
  }, [profileId, connect]);

  const settle = useCallback(async (choice: DriveBook | "apart", password?: string) => {
    if (!offer) return;
    if (choice === "apart") return connect(offer.refreshToken);
    const shared = await openDriveBook(offer.refreshToken, choice, password);
    await connect(offer.refreshToken, (b) => joinBooks(b, shared), password);
  }, [offer, connect]);
  const leave = useCallback(() => setOffer(null), []);

  // A complaint about one place means nothing once another is chosen.
  const error = failed.to === book.backup.to ? failed.error : "";
  const value = useMemo(
    () => ({ busy, error, ...seen, lockedBy: syncing ? seen.lockedBy : "", found: offer?.books ?? null, backUpNow, settle, leave }),
    [busy, error, syncing, seen, offer, backUpNow, settle, leave],
  );
  return <Context value={value}>{children}</Context>;
}
