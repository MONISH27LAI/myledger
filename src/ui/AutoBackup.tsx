import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { BookError, isAutomatic, markBackedUp, planBackup } from "../core/book";
import { sendBackup } from "../storage/destinations";
import { AccessEndedError, claimGoogleReturn } from "../storage/google";
import { useBook } from "./store";

/** Long enough to gather a few quick entries, short enough to finish before the app is closed. */
const SOON_MS = 3000;
const RETRY_MS = 60_000;
const SLOWEST_RETRY_MS = 15 * 60_000;

interface AutoBackupState {
  busy: boolean;
  /** Why the last try failed, or empty */
  error: string;
  backUpNow(): Promise<void>;
}

const Context = createContext<AutoBackupState>({ busy: false, error: "", backUpNow: async () => {} });
export const useAutoBackup = () => useContext(Context);

/** Backs up by itself while the app is open. An iPhone does not let a web app work while it is closed. */
export function AutoBackup({ children }: { children: ReactNode }) {
  const { book, profileId, update, toast } = useBook();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState({ times: 0, error: "", to: book.backup.to });
  const latest = useRef({ book, update });
  latest.current = { book, update };
  const running = useRef<Promise<void> | null>(null);

  const backUpNow = useCallback(() => {
    running.current ??= (async () => {
      const { book: from, update: save } = latest.current;
      setBusy(true);
      try {
        const at = new Date().toISOString();
        await sendBackup(from, profileId, at);
        // If the place was changed meanwhile, the new one still needs its own backup.
        await save((b) => (b.backup === from.backup ? markBackedUp(b, at, from.changesSinceBackup) : b));
        setFailed({ times: 0, error: "", to: from.backup.to });
      } catch (e) {
        if (!(e instanceof BookError)) console.error(e);
        const error = e instanceof BookError ? e.message : "The backup did not work.";
        setFailed((f) => ({ times: f.times + 1, error, to: from.backup.to }));
        if (e instanceof AccessEndedError) await save((b) => planBackup(b, { drive: undefined }));
      } finally {
        running.current = null;
        setBusy(false);
      }
    })();
    return running.current;
  }, [profileId]);

  const automatic = isAutomatic(book.backup);
  const waiting = automatic ? book.changesSinceBackup : 0;
  useEffect(() => {
    if (!waiting || busy) return;
    const go = () => void backUpNow();
    const delay = failed.times ? Math.min(RETRY_MS * 2 ** (failed.times - 1), SLOWEST_RETRY_MS) : SOON_MS;
    const timer = setTimeout(go, delay);
    addEventListener("online", go);
    return () => {
      clearTimeout(timer);
      removeEventListener("online", go);
    };
  }, [waiting, busy, failed.times, book.backup, backUpNow]);

  // Coming back from Google's sign-in page, now that the PIN has been entered.
  useEffect(() => {
    claimGoogleReturn(profileId)?.then(
      async (refreshToken) => {
        await latest.current.update((b) => planBackup(b, { to: "drive", drive: { refreshToken } }));
        setFailed({ times: 0, error: "", to: "drive" });
        toast("Google Drive connected");
      },
      (e) => toast(e instanceof BookError ? e.message : "Google Drive was not connected."),
    );
  }, [profileId, toast]);

  // A complaint about one place means nothing once another is chosen.
  const error = failed.to === book.backup.to ? failed.error : "";
  return <Context value={{ busy, error, backUpNow }}>{children}</Context>;
}
