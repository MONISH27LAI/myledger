import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from "idb";
import { BACKUP_PLACES, BookError, newId, readBook, type Book } from "../core/book";
import { deriveKey, KDF_ITERATIONS, newSalt, open, seal, WrongSecretError, type Sealed } from "./crypto";

/** One person's account on this phone. Only the name is readable without the PIN. */
interface ProfileRecord extends Sealed {
  id: string;
  name: string;
  createdAt: string;
  /** Goes up on every save, so two open windows cannot overwrite each other */
  revision: number;
  failedAttempts: number;
  retryAt: number;
}

interface Schema extends DBSchema {
  profiles: { key: string; value: ProfileRecord };
}

export interface ProfileInfo {
  id: string;
  name: string;
}

export interface Session {
  id: string;
  key: CryptoKey;
  revision: number;
}

export class ConflictError extends BookError {}

/** The app was first called Daybook. A new name here would hide the books people already have. */
const DB_NAME = "daybook";
const FREE_ATTEMPTS = 5;
const WAIT_MS = 30_000;

let connection: Promise<IDBPDatabase<Schema>> | undefined;

function db(): Promise<IDBPDatabase<Schema>> {
  connection ??= openDB<Schema>(DB_NAME, 1, {
    upgrade(database) {
      database.createObjectStore("profiles", { keyPath: "id" });
    },
    terminated() {
      connection = undefined;
    },
  });
  return connection;
}

export async function listProfiles(): Promise<ProfileInfo[]> {
  const records = await (await db()).getAll("profiles");
  return records
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map(({ id, name }) => ({ id, name }));
}

export function checkPin(pin: string): void {
  if (!/^\d{6,12}$/.test(pin)) throw new BookError("Use a PIN of 6 to 12 digits.");
}

async function lockWith(pin: string, book: Book) {
  const salt = newSalt();
  const key = await deriveKey(pin, salt, KDF_ITERATIONS);
  return { key, sealed: { salt, iterations: KDF_ITERATIONS, ...(await seal(key, book)) } };
}

export async function createProfile(pin: string, book: Book): Promise<Session> {
  checkPin(pin);
  const { key, sealed } = await lockWith(pin, book);
  const id = newId();
  await (await db()).add("profiles", {
    id,
    name: book.settings.name,
    createdAt: new Date().toISOString(),
    revision: 1,
    failedAttempts: 0,
    retryAt: 0,
    ...sealed,
  });
  return { id, key, revision: 1 };
}

export async function unlock(
  id: string,
  pin: string,
  now = Date.now(),
): Promise<{ session: Session; book: Book }> {
  const database = await db();
  const record = await database.get("profiles", id);
  if (!record) throw new BookError("This account is no longer on this device.");
  if (record.retryAt > now) {
    const seconds = Math.ceil((record.retryAt - now) / 1000);
    throw new BookError(`Too many wrong tries. Wait ${seconds} seconds.`);
  }

  const key = await deriveKey(pin, record.salt, record.iterations);
  let content: unknown;
  try {
    content = await open(key, record);
  } catch (error) {
    if (!(error instanceof WrongSecretError)) throw error;
    await updateAttempts(id, (r) => {
      r.failedAttempts += 1;
      if (r.failedAttempts >= FREE_ATTEMPTS) r.retryAt = now + WAIT_MS;
    });
    throw new BookError("That PIN is not right.");
  }
  if (record.failedAttempts) {
    await updateAttempts(id, (r) => {
      r.failedAttempts = 0;
      r.retryAt = 0;
    });
  }
  const stored = content as Book;
  // Accounts from older versions may have no plan, or one for a place that is no longer offered.
  const { to, password, drive, server } = stored.backup ?? {};
  return {
    session: { id, key, revision: record.revision },
    // readBook resets everything about backups, which only suits restored files.
    book: {
      ...readBook(stored),
      lastBackupAt: stored.lastBackupAt,
      changesSinceBackup: stored.changesSinceBackup,
      backup: { to: BACKUP_PLACES.find((place) => place === to), password, drive, server },
      sync: stored.sync,
    },
  };
}

async function updateAttempts(id: string, change: (record: ProfileRecord) => void): Promise<void> {
  const tx = (await db()).transaction("profiles", "readwrite");
  const record = await tx.store.get(id);
  if (record) {
    change(record);
    await tx.store.put(record);
  }
  await tx.done;
}

/** Writes in one transaction, so a crash leaves either the old book or the new one. */
async function replace(session: Session, name: string, sealed: Partial<Sealed>): Promise<number> {
  const tx = (await db()).transaction("profiles", "readwrite");
  const record = await tx.store.get(session.id);
  if (!record || record.revision !== session.revision) {
    await tx.done;
    throw new ConflictError(
      record
        ? "This account was changed in another window. Unlock it again to see the latest entries."
        : "This account is no longer on this device.",
    );
  }
  const revision = record.revision + 1;
  await tx.store.put({ ...record, ...sealed, name, revision });
  await tx.done;
  return revision;
}

export async function saveBook(session: Session, book: Book): Promise<Session> {
  const sealed = await seal(session.key, book);
  return { ...session, revision: await replace(session, book.settings.name, sealed) };
}

export async function changePin(session: Session, book: Book, pin: string): Promise<Session> {
  checkPin(pin);
  const { key, sealed } = await lockWith(pin, book);
  return { id: session.id, key, revision: await replace(session, book.settings.name, sealed) };
}

export async function removeProfile(id: string): Promise<void> {
  await (await db()).delete("profiles", id);
}

/** For tests */
export async function resetDatabase(): Promise<void> {
  if (connection) (await connection).close();
  connection = undefined;
  await deleteDB(DB_NAME);
}
