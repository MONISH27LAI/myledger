import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onRequest } from "../functions/api/google";
import { createBook, deleteEntry, planBackup, saveEntry, saveSettings, type Book } from "../src/core/book";
import { readBackup } from "../src/storage/backup";
import { AccessEndedError } from "../src/storage/google";
import { forgetCopies, listDriveBooks, openDriveBook, syncBook } from "../src/storage/sync";
import { FakeGoogle } from "./fake-google";

const SITE = "https://myledgerbook.pages.dev";
const env = { GOOGLE_CLIENT_ID: "the-client", GOOGLE_CLIENT_SECRET: "the-secret" };

let google: FakeGoogle;
let key = 0;
let refreshToken = "";
beforeEach(() => {
  google = new FakeGoogle();
  refreshToken = `person-${++key}`;
  forgetCopies();
  vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), `${SITE}/`);
    if (url.origin === SITE) {
      const headers = { ...(init.headers as object), ...(init.method === "POST" && { origin: SITE }) };
      return onRequest({ request: new Request(url, { ...init, headers }), env });
    }
    if (url.host === "oauth2.googleapis.com") return google.token(new URLSearchParams(String(init.body)));
    return google.drive(init.method ?? "GET", url.href, new Headers(init.headers), String(init.body ?? ""));
  });
});
afterEach(() => vi.unstubAllGlobals());

const asked = (body: unknown, headers: Record<string, string> = { origin: SITE }) =>
  onRequest({
    request: new Request(`${SITE}/api/google`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) }),
    env,
  });

describe("sign-in helper", () => {
  it("tells the app its public id and never the secret", async () => {
    const answer = await onRequest({ request: new Request(`${SITE}/api/google`), env });
    expect(await answer.text()).toBe('{"clientId":"the-client"}');
    expect((await onRequest({ request: new Request(`${SITE}/api/google`), env: {} })).status).toBe(503);
  });

  it("swaps a code using the secret and the exact return address", async () => {
    const answer = await asked({ code: "one-time", verifier: "proof" });
    expect(google.tokenRequests).toEqual([{
      client_id: "the-client", client_secret: "the-secret", grant_type: "authorization_code",
      code: "one-time", code_verifier: "proof", redirect_uri: `${SITE}/`,
    }]);
    const text = await answer.text();
    expect(text).toContain("access-1");
    expect(text).not.toContain("the-secret");
    expect(answer.headers.get("cache-control")).toBe("no-store");
  });

  it("refuses other sites and requests that make no sense", async () => {
    expect((await asked({ refreshToken: "k" }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await asked({ refreshToken: "k" }, {})).status).toBe(403);
    for (const bad of ["not json", "null", "[]", {}, { code: "x" }, { refreshToken: 5 }, { refreshToken: "" }]) {
      expect((await asked(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await asked({ refreshToken: "k".repeat(9000) })).status).toBe(413);
    expect(google.tokenRequests).toEqual([]);
  });

  it("says when access has ended", async () => {
    google.ended = true;
    const answer = await asked({ refreshToken: "k" });
    expect([answer.status, await answer.json()]).toEqual([401, { error: "ended" }]);
    expect(await (await asked({ code: "old", verifier: "v" })).json()).toEqual({ error: "refused" });
  });
});

/** One phone or computer with the app open. */
class Device {
  book: Book;
  constructor(readonly name: string, book: Book, password?: string) {
    this.book = planBackup(book, { to: "drive", drive: { refreshToken }, password });
  }
  update = async (change: (book: Book) => Book) => void (this.book = change(this.book));
  sync = () => syncBook(this.book, this.update, this.name);
  spend(amount: number, payee = "") {
    this.book = saveEntry(this.book, {
      type: "expense", date: "2026-12-25", amount, payee, note: "",
      accountId: this.book.accounts[0]!.id, categoryId: this.book.categories[0]!.id,
    });
    return this.book.entries.at(-1)!.id;
  }
  get amounts() {
    return this.book.entries.map((e) => e.amount).sort((a, b) => a - b);
  }
}

const newBook = (name = "Asha") => createBook({ name, email: "asha@example.com", currency: "INR" });

async function pair() {
  const phone = new Device("iPhone", newBook());
  phone.spend(100, "Market ₹");
  await phone.sync();
  const [found] = await listDriveBooks(refreshToken);
  const computer = new Device("Windows computer", await openDriveBook(refreshToken, found!));
  await computer.sync();
  return { phone, computer };
}

describe("a phone and a computer sharing one Google Drive", () => {
  it("brings the records to the second device and keeps both up to date", async () => {
    const { phone, computer } = await pair();
    expect(computer.amounts).toEqual([100]);
    computer.spend(250);
    phone.spend(75);
    await computer.sync();
    expect((await phone.sync()).received).toBe(true);
    expect(await computer.sync()).toMatchObject({ received: true, others: [{ name: "iPhone" }], lockedBy: "", problem: "" });
    expect(phone.amounts).toEqual([75, 100, 250]);
    expect(computer.amounts).toEqual([75, 100, 250]);
    expect([phone.book.changesSinceBackup, computer.book.changesSinceBackup]).toEqual([0, 0]);
  });

  it("carries deletions and settings across", async () => {
    const { phone, computer } = await pair();
    phone.book = saveSettings(deleteEntry(phone.book, phone.book.entries[0]!.id), { yearStartMonth: 4 });
    await phone.sync();
    await computer.sync();
    expect(computer.amounts).toEqual([]);
    expect(computer.book.settings.yearStartMonth).toBe(4);
  });

  it("gives each device its own file, and leaves Drive alone when nothing changed", async () => {
    const { phone, computer } = await pair();
    expect(google.copies.map((f) => f.name).sort()).toEqual(["MyLedger Asha (Windows computer).json", "MyLedger Asha (iPhone).json"]);
    const folder = google.files.find((f) => f.name === "MyLedger")!;
    expect(google.copies.every((f) => f.parents?.[0] === folder.id)).toBe(true);
    await phone.sync();
    google.calls = [];
    const before = phone.book;
    await phone.sync();
    await computer.sync();
    expect(google.calls).toEqual(["GET files", "GET files"]);
    expect(phone.book).toBe(before);
  });

  it("saves files that restore the book and hold no keys", async () => {
    const { phone } = await pair();
    const text = google.copies[0]!.text!;
    expect((await readBackup(text)).entries).toEqual(phone.book.entries);
    expect(text).not.toContain(refreshToken);
    expect(text).not.toContain(phone.book.sync!.device);
  });

  it("never saves a readable file beside a locked one", async () => {
    const { phone, computer } = await pair();
    phone.book = planBackup(phone.book, { password: "blue kettle" });
    phone.spend(999, "Secret shop");
    await phone.sync();
    expect(google.copies.find((f) => f.name.includes("iPhone"))!.text).not.toContain("Secret shop");
    computer.spend(5, "Night bus");
    expect((await computer.sync()).lockedBy).toBe("iPhone");
    expect(computer.amounts).toEqual([5, 100]);
    expect(computer.book.changesSinceBackup).toBeGreaterThan(0);
    expect(google.copies.find((f) => f.name.includes("Windows"))!.text).not.toContain("Night bus");
    computer.book = planBackup(computer.book, { password: "wrong one" });
    expect((await computer.sync()).lockedBy).toBe("iPhone");
    computer.book = planBackup(computer.book, { password: "blue kettle" });
    expect((await computer.sync()).lockedBy).toBe("");
    await phone.sync();
    expect(phone.amounts).toEqual([5, 100, 999]);
    expect(computer.amounts).toEqual([5, 100, 999]);
    expect(google.copies.some((f) => f.text!.includes("Secret shop"))).toBe(false);
  });

  it("makes its file again if someone deletes it from Drive", async () => {
    const { phone } = await pair();
    google.copies.find((f) => f.name.includes("iPhone"))!.trashed = true;
    await phone.sync();
    expect(google.copies.filter((f) => f.name.includes("iPhone") && !f.trashed)).toHaveLength(1);
    google.files = [];
    await phone.sync();
    expect(google.copies).toHaveLength(1);
  });

  it("does not make a second file while Drive is slow to list the first", async () => {
    const phone = new Device("iPhone", newBook());
    await phone.sync();
    const { appProperties } = google.copies[0]!;
    google.copies[0]!.appProperties = { ...appProperties, device: "not listed yet" };
    phone.spend(8);
    await phone.sync();
    expect(google.copies).toHaveLength(1);
  });

  it("leaves out a damaged file, says so, and still saves its own", async () => {
    const { phone, computer } = await pair();
    google.copies.find((f) => f.name.includes("Windows"))!.text = "{ broken";
    phone.spend(40);
    const { problem } = await phone.sync();
    expect(problem).toContain("Windows computer could not be used");
    expect(google.copies.find((f) => f.name.includes("iPhone"))!.text).toContain('"amount": 40,');
    await computer.sync();
    computer.spend(41);
    await computer.sync();
    expect((await phone.sync()).problem).toBe("");
    expect(phone.amounts).toEqual([40, 41, 100]);
  });

  it("keeps an entry made while a round is under way, and sends it next time", async () => {
    const { phone, computer } = await pair();
    phone.spend(1);
    const round = phone.sync();
    phone.spend(2);
    await round;
    phone.spend(3);
    expect(phone.book.changesSinceBackup).toBeGreaterThan(0);
    await phone.sync();
    await computer.sync();
    expect(computer.amounts).toEqual([1, 2, 3, 100]);
  });

  it("still sends a change when the app locks during the round", async () => {
    const { phone, computer } = await pair();
    computer.spend(7);
    await computer.sync();
    phone.spend(5);
    await syncBook(phone.book, async () => {}, phone.name);
    await computer.sync();
    expect(computer.amounts).toEqual([5, 7, 100]);
    // Nothing was marked as sent, so the next unlock tidies up without a second file.
    expect(phone.book.changesSinceBackup).toBeGreaterThan(0);
    await phone.sync();
    expect(phone.amounts).toEqual([5, 7, 100]);
    expect((await listDriveBooks(refreshToken))[0]!.copies).toHaveLength(2);
  });

  it("makes no file for a device that locked before its first round", async () => {
    const phone = new Device("iPhone", newBook());
    phone.spend(5);
    await syncBook(phone.book, async () => {}, phone.name);
    expect(await listDriveBooks(refreshToken)).toEqual([]);
  });

  it("stops if Drive is disconnected during a round", async () => {
    const { phone } = await pair();
    phone.spend(1);
    const round = phone.sync();
    phone.book = planBackup(phone.book, { drive: undefined });
    google.calls = [];
    await round;
    expect(google.calls).not.toContain("PUT upload");
    expect(phone.book.backup.drive).toBeUndefined();
  });

  it("keeps two people's records apart in one Drive", async () => {
    const { phone } = await pair();
    const ravi = new Device("iPad", newBook("Ravi"));
    ravi.spend(7);
    await ravi.sync();
    await phone.sync();
    expect(phone.amounts).toEqual([100]);
    const books = await listDriveBooks(refreshToken);
    expect(books.map((b) => [b.person, b.copies.length]).sort()).toEqual([["Asha", 2], ["Ravi", 1]]);
  });

  it("renews an access key that Google stopped accepting", async () => {
    const { phone } = await pair();
    google.valid.clear();
    phone.spend(1);
    await phone.sync();
    expect(google.copies.find((f) => f.name.includes("iPhone"))!.text).toContain('"amount": 1,');
  });

  it("explains what went wrong and keeps the changes waiting", async () => {
    const { phone } = await pair();
    phone.spend(1);
    google.full = true;
    await expect(phone.sync()).rejects.toThrow("Drive is full");
    google.ended = true;
    google.valid.clear();
    await expect(phone.sync()).rejects.toBeInstanceOf(AccessEndedError);
    vi.stubGlobal("fetch", async () => { throw new TypeError("offline"); });
    await expect(phone.sync()).rejects.toThrow("no connection");
    vi.stubGlobal("fetch", async () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } }));
    await expect(syncBook(planBackup(phone.book, { drive: { refreshToken: "new" } }), phone.update, "iPhone")).rejects.toThrow("not set up");
    expect(phone.book.changesSinceBackup).toBeGreaterThan(0);
  });
});
