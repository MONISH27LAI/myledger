import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Book } from "../core/book";
import { googleReturnFor } from "../storage/google";
import { changePin, ConflictError, removeProfile, saveBook, type Session } from "../storage/profiles";
import { Accounts } from "./Accounts";
import { AutoBackup } from "./AutoBackup";
import { goFirst, goInside, useBack } from "./back";
import { CirclingBooks } from "./CirclingBooks";
import { DriveFound } from "./DriveSync";
import { Entries } from "./Entries";
import { EntryForm } from "./EntryForm";
import fan from "./fan.png";
import { Gate } from "./Gate";
import { Icon } from "./icons";
import { DEVICE, wantsMotion } from "./platform";
import { Reports } from "./Reports";
import { SettingsPage } from "./SettingsPage";
import { BookContext, useBook, type OpenBook } from "./store";

interface Opened {
  session: Session;
  book: Book;
}

const TABS = [
  ["entries", "Entries"],
  ["reports", "Reports"],
  ["accounts", "Accounts"],
  ["settings", "Settings"],
] as const;
type Tab = (typeof TABS)[number][0];

export function App() {
  const [opened, setOpened] = useState<Opened | null>(null);
  const [notice, setNotice] = useState("");
  const [toast, setToast] = useState("");
  /** Books circle while this is set, starting from where the sunrise book stood. */
  const [circling, setCircling] = useState<{ from: DOMRect | null } | null>(null);
  const current = useRef<Opened | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const show = useCallback((next: Opened | null) => {
    current.current = next;
    setOpened(next);
  }, []);
  const lock = useCallback((why = "") => {
    setNotice(why);
    show(null);
    goFirst();
  }, [show]);

  /** Saves run one at a time, each starting from the result of the one before. */
  const save = useCallback((change: (from: Opened) => Promise<Opened>) => {
    const run = queue.current.then(async () => {
      const from = current.current;
      if (!from) return;
      try {
        const next = await change(from);
        // Locked while saving: the change is stored, so just stay locked.
        if (current.current === from && next !== from) show(next);
      } catch (error) {
        if (error instanceof ConflictError) lock(error.message);
        throw error;
      }
    });
    queue.current = run.catch(() => {});
    return run;
  }, [lock, show]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const minutes = opened?.book.settings.autoLockMinutes;
  useEffect(() => {
    if (!minutes) return;
    let last = Date.now();
    const check = () => {
      if (Date.now() - last > minutes * 60_000) lock();
    };
    const active = () => {
      check();
      last = Date.now();
    };
    const timer = setInterval(check, 10_000);
    document.addEventListener("visibilitychange", check);
    addEventListener("pointerdown", active);
    addEventListener("keydown", active);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      removeEventListener("pointerdown", active);
      removeEventListener("keydown", active);
    };
  }, [minutes, lock]);

  const value = useMemo<OpenBook | null>(
    () =>
      opened && {
        book: opened.book,
        profileId: opened.session.id,
        update: (change) =>
          save(async (from) => {
            const book = change(from.book);
            return book === from.book ? from : { session: await saveBook(from.session, book), book };
          }),
        setPin: (pin) => save(async ({ session, book }) => ({ session: await changePin(session, book, pin), book })),
        lock: () => lock(),
        remove: async () => {
          await queue.current;
          await removeProfile(opened.session.id);
          lock(`${opened.book.settings.name}'s account was removed from this ${DEVICE}.`);
        },
        toast: setToast,
      },
    [opened, save, lock],
  );

  if (!value) {
    return (
      <Gate
        notice={notice}
        onOpen={(session, book) => {
          const connecting = googleReturnFor() === session.id;
          setCircling(wantsMotion() && !connecting ? { from: document.querySelector(".book")?.getBoundingClientRect() ?? null } : null);
          show({ session, book });
          goFirst();
        }}
      />
    );
  }
  return (
    <BookContext value={value}>
      <AutoBackup>
        <Main />
        <DriveFound />
      </AutoBackup>
      <div className="toast" role="status">{toast && <span>{toast}</span>}</div>
      {circling && <CirclingBooks from={circling.from} onDone={() => setCircling(null)} />}
    </BookContext>
  );
}

function Main() {
  const { lock } = useBook();
  const [tab, setTab] = useState<Tab>("entries");
  const [adding, setAdding] = useState(false);
  const open = (next: Tab) => {
    setTab(next);
    scrollTo(0, 0);
  };
  const go = (next: Tab) => {
    if (next === "entries") goFirst();
    else goInside();
    open(next);
  };
  useBack(() => open("entries"));
  const button = ([id, label]: (typeof TABS)[number]) => (
    <button key={id} type="button" aria-current={tab === id ? "page" : undefined} onClick={() => go(id)}>
      <Icon name={id} />
      {label}
    </button>
  );
  return (
    <>
      <nav className="tabs" aria-label="Main">
        <p className="wordmark"><img src={fan} alt="" width="900" height="450" />MyLedger</p>
        <button type="button" className="add" onClick={() => setAdding(true)}>
          <Icon name="plus" /><span>New entry</span>
        </button>
        {TABS.map(button)}
        <button type="button" className="lock" onClick={lock}><Icon name="lock" />Lock</button>
      </nav>
      <main>
        {tab === "entries" && <Entries onAdd={() => setAdding(true)} />}
        {tab === "reports" && <Reports />}
        {tab === "accounts" && <Accounts />}
        {tab === "settings" && <SettingsPage />}
      </main>
      {adding && <EntryForm onClose={() => setAdding(false)} />}
    </>
  );
}
