import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Book } from "../core/book";
import { changePin, ConflictError, removeProfile, saveBook, type Session } from "../storage/profiles";
import { Accounts } from "./Accounts";
import { Entries } from "./Entries";
import { EntryForm } from "./EntryForm";
import { Gate } from "./Gate";
import { Icon } from "./icons";
import { Reports } from "./Reports";
import { SettingsPage } from "./SettingsPage";
import { BookContext, type OpenBook } from "./store";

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
  const current = useRef<Opened | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const show = useCallback((next: Opened | null) => {
    current.current = next;
    setOpened(next);
  }, []);
  const lock = useCallback((why = "") => {
    setNotice(why);
    show(null);
  }, [show]);

  /** Saves run one at a time, each starting from the result of the one before. */
  const save = useCallback((change: (from: Opened) => Promise<Opened>) => {
    const run = queue.current.then(async () => {
      const from = current.current;
      if (!from) return;
      try {
        const next = await change(from);
        // Locked while saving: the change is stored, so just stay locked.
        if (current.current === from) show(next);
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
          save(async ({ session, book }) => {
            const next = change(book);
            return { session: await saveBook(session, next), book: next };
          }),
        setPin: (pin) => save(async ({ session, book }) => ({ session: await changePin(session, book, pin), book })),
        lock: () => lock(),
        remove: async () => {
          await queue.current;
          await removeProfile(opened.session.id);
          lock(`${opened.book.settings.name}'s account was removed from this phone.`);
        },
        toast: setToast,
      },
    [opened, save, lock],
  );

  if (!value) return <Gate notice={notice} onOpen={(session, book) => show({ session, book })} />;
  return (
    <BookContext value={value}>
      <Main />
      <div className="toast" role="status">{toast && <span>{toast}</span>}</div>
    </BookContext>
  );
}

function Main() {
  const [tab, setTab] = useState<Tab>("entries");
  const [adding, setAdding] = useState(false);
  const go = (next: Tab) => {
    setTab(next);
    scrollTo(0, 0);
  };
  const button = ([id, label]: (typeof TABS)[number]) => (
    <button key={id} type="button" aria-current={tab === id ? "page" : undefined} onClick={() => go(id)}>
      <Icon name={id} />
      {label}
    </button>
  );
  return (
    <>
      <main>
        {tab === "entries" && <Entries onAdd={() => setAdding(true)} />}
        {tab === "reports" && <Reports />}
        {tab === "accounts" && <Accounts />}
        {tab === "settings" && <SettingsPage />}
      </main>
      <nav className="tabs" aria-label="Main">
        {TABS.slice(0, 2).map(button)}
        <button type="button" className="add" aria-label="Add entry" onClick={() => setAdding(true)}>
          <Icon name="plus" />
        </button>
        {TABS.slice(2).map(button)}
      </nav>
      {adding && <EntryForm onClose={() => setAdding(false)} />}
    </>
  );
}
