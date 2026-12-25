import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createBook, isAutomatic, markBackedUp, planBackup, saveEntry, type Book } from "../src/core/book";
import { PasswordNeededError, readBackup, writeBackup } from "../src/storage/backup";
import {
  changePin, ConflictError, createProfile, listProfiles, removeProfile, resetDatabase, saveBook, unlock,
} from "../src/storage/profiles";

const person = (name: string) => createBook({ name, email: `${name.toLowerCase()}@example.com`, currency: "INR" });

function spend(book: Book, amount: number, payee = ""): Book {
  return saveEntry(book, {
    type: "expense", date: "2026-12-25", amount, payee, note: "",
    accountId: book.accounts[0]!.id,
    categoryId: book.categories[0]!.id,
  });
}

beforeEach(resetDatabase);

describe("private accounts on one phone", () => {
  it("keeps two people apart", async () => {
    const asha = await createProfile("111111", spend(person("Asha"), 500));
    await createProfile("222222", spend(person("Ravi"), 900));
    expect((await listProfiles()).map((p) => p.name)).toEqual(["Asha", "Ravi"]);
    expect((await unlock(asha.id, "111111")).book.entries[0]!.amount).toBe(500);
    await expect(unlock(asha.id, "222222")).rejects.toThrow("not right");
  });

  it("stores nothing readable except the name", async () => {
    await createProfile("111111", spend(person("Asha"), 500, "Secret Shop"));
    const request = indexedDB.open("daybook");
    const raw = await new Promise<any[]>((resolve) => {
      request.onsuccess = () => {
        const all = request.result.transaction("profiles").objectStore("profiles").getAll();
        all.onsuccess = () => { request.result.close(); resolve(all.result); };
      };
    });
    const visible = JSON.stringify(raw[0], (_, v) => (v instanceof Uint8Array ? Buffer.from(v).toString("latin1") : v));
    expect(visible).toContain("Asha");
    for (const secret of ["Secret Shop", "asha@example.com", "111111", "Groceries"]) expect(visible).not.toContain(secret);
  });

  it("slows down PIN guessing, even with the right PIN", async () => {
    const { id } = await createProfile("111111", person("Asha"));
    const now = 1_000_000;
    for (let i = 0; i < 5; i++) await expect(unlock(id, "000000", now)).rejects.toThrow("not right");
    await expect(unlock(id, "111111", now + 1000)).rejects.toThrow("Wait 29 seconds");
    await expect(unlock(id, "111111", now + 30_000)).resolves.toBeTruthy();
  });

  it("saves, changes the PIN and removes only the chosen account", async () => {
    const book = person("Asha");
    let session = await createProfile("111111", book);
    await createProfile("222222", person("Ravi"));
    const spent = spend(book, 700);
    session = await saveBook(session, spent);
    session = await changePin(session, spent, "333333");
    await expect(unlock(session.id, "111111")).rejects.toThrow("not right");
    expect((await unlock(session.id, "333333")).book).toEqual(spent);
    await removeProfile(session.id);
    expect((await listProfiles()).map((p) => p.name)).toEqual(["Ravi"]);
  });

  it("does not let two open windows overwrite each other", async () => {
    const book = person("Asha");
    const first = await createProfile("111111", book);
    const second = (await unlock(first.id, "111111")).session;
    await saveBook(first, spend(book, 100));
    await expect(saveBook(second, spend(book, 200))).rejects.toBeInstanceOf(ConflictError);
    expect((await unlock(first.id, "111111")).book.entries[0]!.amount).toBe(100);
  });

  it("keeps the backup plan on the phone, unreadable, through a PIN change", async () => {
    const book = planBackup(person("Asha"), { to: "server", server: { url: "https://pc.example/", key: "lasting-key" } });
    const session = await createProfile("123456", book);
    expect((await unlock(session.id, "123456")).book.backup).toEqual(book.backup);
    await changePin(session, book, "654321");
    expect((await unlock(session.id, "654321")).book.backup).toEqual(book.backup);
    const stored = await new Promise<unknown[]>((resolve) => {
      indexedDB.open("daybook").onsuccess = function () {
        const database = this.result;
        database.transaction("profiles").objectStore("profiles").getAll().onsuccess = function () {
          // Left open, it would block the reset before the next test.
          database.close();
          resolve(this.result);
        };
      };
    });
    const bytes = (stored[0] as { data: Uint8Array }).data;
    expect(new TextDecoder("latin1").decode(bytes) + JSON.stringify(stored)).not.toContain("lasting-key");
  });

  it("gives accounts from before automatic backups a plan", async () => {
    const { backup: _none, ...old } = person("Asha");
    const session = await createProfile("123456", old as Book);
    expect((await unlock(session.id, "123456")).book.backup).toEqual({});
  });

  it("gives an older account the newer categories and keeps everything else", async () => {
    const { categorySet: _set, ...now } = person("Asha");
    const older = { ...now, categories: now.categories.filter((c) => !["Fuel", "Travel"].includes(c.name)), changesSinceBackup: 3 };
    const { id } = await createProfile("246810", older as Book);
    const opened = await unlock(id, "246810");
    expect(opened.book.categories.map((c) => c.name)).toEqual(expect.arrayContaining(["Fuel", "Travel"]));
    expect(opened.book.categories).toEqual(expect.arrayContaining(older.categories));
    expect(opened.book).toMatchObject({ accounts: older.accounts, changesSinceBackup: 3 });

    // Once saved, one the person deletes stays deleted.
    const without = { ...opened.book, categories: opened.book.categories.filter((c) => c.name !== "Travel") };
    await saveBook(opened.session, without);
    expect((await unlock(id, "246810")).book.categories).toEqual(without.categories);
  });

  it("asks again when an older account used a place that is gone", async () => {
    const server = { url: "https://pc.example/", key: "server-key" };
    const old = { ...person("Asha"), backup: { to: "drive", drive: { refreshToken: "k" }, server } };
    const session = await createProfile("123456", old as unknown as Book);
    expect((await unlock(session.id, "123456")).book.backup).toEqual({ server });
  });

  it("refuses weak PINs", async () => {
    for (const pin of ["", "12345", "abcdef", "1234567890123"]) {
      await expect(createProfile(pin, person("Asha"))).rejects.toThrow("6 to 12 digits");
    }
  });
});

describe("backup files", () => {
  const book = spend(person("Asha"), 4500, "Market ₹");
  const at = "2026-12-25T10:00:00.000Z";
  const restored = { ...book, changesSinceBackup: 0, lastBackupAt: at };

  it("restores a plain backup on another phone", async () => {
    expect(await readBackup(await writeBackup(book, at))).toEqual(restored);
  });

  it("restores a password-protected backup only with its password", async () => {
    const file = await writeBackup(book, at, "blue kettle");
    expect(file).not.toContain("Market");
    expect(await readBackup(file, "blue kettle")).toEqual(restored);
    await expect(readBackup(file)).rejects.toBeInstanceOf(PasswordNeededError);
    await expect(readBackup(file, "red kettle")).rejects.toThrow("does not open");
  });

  it("never carries keys to a server, or lets a file choose one", async () => {
    const connected = planBackup(book, {
      to: "server", password: "blue kettle", server: { url: "https://pc.example/", key: "server-key" },
    });
    const file = await writeBackup(connected, at);
    for (const secret of ["server-key", "blue kettle", "pc.example"]) expect(file).not.toContain(secret);
    const forged = JSON.parse(file);
    forged.book.backup = connected.backup;
    expect((await readBackup(JSON.stringify(forged))).backup).toEqual({});
  });

  it("counts the whole book as waiting when it gets a new automatic place", () => {
    const saved = markBackedUp(book, at, book.changesSinceBackup);
    expect(saved.changesSinceBackup).toBe(0);
    expect(planBackup(saved, { to: "email" }).changesSinceBackup).toBe(0);
    const connected = planBackup(saved, { to: "server", server: { url: "https://pc.example/", key: "k" } });
    expect(connected.changesSinceBackup).toBe(1);
    expect(isAutomatic(connected.backup)).toBe(true);
    expect(isAutomatic(planBackup(connected, { to: "file" }).backup)).toBe(false);
    expect(isAutomatic(planBackup(saved, { to: "server" }).backup)).toBe(false);
  });

  it("still opens backups made while the app was called Daybook", async () => {
    for (const password of [undefined, "blue kettle"]) {
      const older = { ...JSON.parse(await writeBackup(book, at, password)), app: "daybook" };
      expect("encrypted" in older).toBe(Boolean(password));
      expect((await readBackup(JSON.stringify(older), password)).entries).toEqual(book.entries);
    }
  });

  it("explains files it cannot use", async () => {
    await expect(readBackup("hello")).rejects.toThrow("not a MyLedger backup");
    await expect(readBackup("null")).rejects.toThrow("not a MyLedger backup");
    await expect(readBackup('{"app":"myledger","format":9}')).rejects.toThrow("newer version");
    await expect(readBackup('{"app":"myledger","format":1,"encrypted":{"iterations":1e12}}', "x")).rejects.toThrow("damaged");
  });
});
