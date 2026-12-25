import { BookError, markBackedUp, newId, type Book } from "../core/book";
import { mergeBooks } from "../core/merge";
import { PasswordNeededError, readBackup, WrongPasswordError, writeBackup } from "./backup";
import { isCopyThere, listCopies, readCopy, saveCopy, type DriveCopy } from "./google";

/**
 * Keeps one person's devices in step through their own Google Drive.
 *
 * Each device writes only its own copy of the whole book and reads the others. Two
 * devices can therefore never overwrite each other, however badly their timing
 * clashes, and each copy is a complete backup that restores on its own.
 */

/** A book found in someone's Drive, with the copy each device keeps of it. */
export interface DriveBook {
  id: string;
  person: string;
  copies: DriveCopy[];
}

export interface OtherDevice {
  name: string;
  at: string;
}

export interface SyncResult {
  /** Something new arrived from another device */
  received: boolean;
  others: OtherDevice[];
  /** A device whose copy has a password this one does not have, or empty */
  lockedBy: string;
  /** Why one of the copies had to be left out, or empty */
  problem: string;
}

/** Copies already read, by file. Without this every check would fetch them all again. */
const opened = new Map<string, { version: string; result: Promise<Book> }>();

/** Call when the app locks: these hold readable records. */
export const forgetCopies = () => opened.clear();

/** Damaged, or made by a newer version of the app. The other copies are still good. */
class UnusableCopyError extends BookError {}

const needsPassword = (error: unknown) => error instanceof PasswordNeededError || error instanceof WrongPasswordError;

async function openCopy(token: string, copy: DriveCopy, password: string | undefined): Promise<Book> {
  const version = JSON.stringify([copy.md5Checksum, password]);
  const known = opened.get(copy.id);
  if (known?.version === version) return known.result;
  const text = await readCopy(token, copy.id);
  const result = readBackup(text, password).catch((error) => {
    if (needsPassword(error) || !(error instanceof BookError)) throw error;
    throw new UnusableCopyError(`The copy from ${copy.appProperties.on} could not be used. ${error.message}`);
  });
  opened.set(copy.id, { version, result });
  return result;
}

export async function listDriveBooks(token: string): Promise<DriveBook[]> {
  const books = new Map<string, DriveBook>();
  for (const copy of await listCopies(token)) {
    const id = copy.appProperties.book;
    const known = books.get(id);
    if (known) known.copies.push(copy);
    else books.set(id, { id, person: copy.description, copies: [copy] });
  }
  return [...books.values()];
}

/** Everything any device has saved of this book. */
export async function openDriveBook(token: string, { copies }: DriveBook, password?: string): Promise<Book> {
  const books = await Promise.all(copies.map((copy) => openCopy(token, copy, password)));
  return books.reduce(mergeBooks);
}

async function fingerprint(book: Book): Promise<string> {
  const { settings: { autoLockMinutes: _, ...settings }, settingsAt, accounts, categories, categorySet, entries, deleted } = book;
  const text = JSON.stringify([settings, settingsAt, accounts, categories, categorySet, entries, deleted, book.backup.password]);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function copyName(person: string, device: string): string {
  const safe = person.replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  return `${["MyLedger", safe].filter(Boolean).join(" ")} (${device}).json`;
}

/**
 * One round: take in what the other devices have, then save this device's copy if
 * it holds anything new. `update` changes the open book and stores it on the device.
 */
export async function syncBook(
  from: Book,
  update: (change: (book: Book) => Book) => Promise<void>,
  deviceName: string,
): Promise<SyncResult> {
  const { drive, password } = from.backup;
  if (!drive) throw new BookError("Connect Google Drive first.");
  const token = drive.refreshToken;
  const device = from.sync?.device ?? newId();
  const copies = (await listCopies(token)).filter((c) => c.appProperties.book === from.id);
  const others = copies.filter((c) => c.appProperties.device !== device);
  const result: SyncResult = {
    received: false,
    // Newest first, so an app that was installed again on the same device counts once.
    others: [...new Map(others.toReversed().map((c) => [c.appProperties.on, { name: c.appProperties.on, at: c.modifiedTime }])).values()].reverse(),
    lockedBy: "",
    problem: "",
  };

  const books: Book[] = [];
  for (const copy of others) {
    try {
      books.push(await openCopy(token, copy, password));
    } catch (error) {
      if (needsPassword(error)) result.lockedBy = copy.appProperties.on;
      else if (error instanceof UnusableCopyError) result.problem = error.message;
      else throw error;
    }
  }

  let now: Book | undefined;
  let locked = true;
  await update((book) => {
    locked = false;
    // The place was changed meanwhile, or another book is open: leave it alone.
    if (book.id !== from.id || book.backup !== from.backup) return book;
    const merged = books.reduce(mergeBooks, book);
    result.received = merged !== book;
    now = merged.sync ? merged : { ...merged, sync: { device } };
    return now;
  });
  // Locked since the round began: nothing can be taken in, but this device's own changes can still go out.
  if (locked && from.sync) now = from;
  // A readable copy beside a locked one would defeat its password, so wait for it.
  if (!now || (result.lockedBy && !password)) return result;

  const book = now;
  const sent = await fingerprint(book);
  const own = copies.find((c) => c.appProperties.device === device)?.id;
  let fileId = own ?? book.sync?.fileId;
  // A new file can take a moment to be listed, so its absence alone proves nothing.
  if (!own && fileId && !(await isCopyThere(token, fileId))) fileId = undefined;
  const at = new Date().toISOString();
  if (!fileId || book.sync?.sent !== sent) {
    fileId = await saveCopy(token, fileId, {
      name: copyName(book.settings.name, deviceName),
      description: book.settings.name,
      appProperties: { book: book.id, device, on: deviceName },
      text: await writeBackup(book, at, password),
    });
  } else if (!book.changesSinceBackup) {
    return result;
  }
  await update((b) =>
    b.id === book.id && b.backup === book.backup
      ? { ...markBackedUp(b, at, book.changesSinceBackup), sync: { device, fileId, sent } }
      : b,
  );
  return result;
}
