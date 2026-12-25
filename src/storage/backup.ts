import { BookError, readBook, type Book } from "../core/book";
import { deriveKey, fromBase64, KDF_ITERATIONS, newSalt, open, seal, toBase64, WrongSecretError } from "./crypto";

/**
 * A backup is one text file. It is readable by default, on purpose: it is the
 * only way back in when someone forgets their PIN. A password is optional.
 */

const MAX_ITERATIONS = 5_000_000;

export class PasswordNeededError extends Error {}
export class WrongPasswordError extends BookError {}

export async function writeBackup(full: Book, createdAt: string, password?: string): Promise<string> {
  const { backup: _keys, sync: _device, ...book } = full;
  const head = { app: "myledger", format: 1, createdAt };
  if (!password) return JSON.stringify({ ...head, book }, null, 1);
  const salt = newSalt();
  const { iv, data } = await seal(await deriveKey(password, salt, KDF_ITERATIONS), book);
  return JSON.stringify({
    ...head,
    encrypted: {
      salt: toBase64(salt),
      iterations: KDF_ITERATIONS,
      iv: toBase64(iv),
      data: toBase64(data),
    },
  });
}

export async function readBackup(text: string, password?: string): Promise<Book> {
  let file: Record<string, unknown>;
  try {
    file = JSON.parse(text.replace(/^\ufeff/, ""));
  } catch {
    throw new BookError("This is not a MyLedger backup file.");
  }
  // Backups made while the app was called Daybook still open.
  if (file?.app !== "myledger" && file?.app !== "daybook") throw new BookError("This is not a MyLedger backup file.");
  if (file.format !== 1) {
    throw new BookError("This backup was made by a newer version of MyLedger. Update the app first.");
  }

  let content = file.book;
  if (file.encrypted) {
    if (!password) throw new PasswordNeededError();
    const e = file.encrypted as Record<string, unknown>;
    const iterations = e.iterations;
    let salt, iv, data;
    try {
      if (typeof iterations !== "number" || !(iterations > 0 && iterations <= MAX_ITERATIONS)) throw 0;
      salt = fromBase64(e.salt as string);
      iv = fromBase64(e.iv as string);
      data = fromBase64(e.data as string);
    } catch {
      throw new BookError("This backup is damaged and cannot be read.");
    }
    try {
      content = await open(await deriveKey(password, salt, iterations), { iv, data });
    } catch (error) {
      if (error instanceof WrongSecretError) {
        throw new WrongPasswordError("That password does not open this backup.");
      }
      throw error;
    }
  }
  const createdAt = typeof file.createdAt === "string" ? file.createdAt : null;
  return { ...readBook(content), lastBackupAt: createdAt };
}
