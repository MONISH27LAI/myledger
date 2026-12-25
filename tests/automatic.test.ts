import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createBook, planBackup, saveEntry, type Book } from "../src/core/book";
import { today } from "../src/core/dates";
import { readBackup } from "../src/storage/backup";
import { backupName, checkServer, sendBackup } from "../src/storage/destinations";

const SITE = "https://myledgerbook.pages.dev";
const PROFILE = "3f0c9a52-1111-4222-8333-444455556666";
const at = "2026-12-25T10:00:00.000Z";
const month = today().slice(0, 7);

function busy(name = "Asha"): Book {
  const book = createBook({ name, email: "asha@example.com", currency: "INR" });
  return saveEntry(book, {
    type: "expense", date: "2026-12-25", amount: 4500, payee: "Market ₹", note: "",
    accountId: book.accounts[0]!.id, categoryId: book.categories[0]!.id,
  });
}

describe("a person's own server", () => {
  const key = "a-long-enough-test-key-123";
  const folder = mkdtempSync(join(tmpdir(), "myledger-test-"));
  let child: ChildProcess;
  let url = "";
  beforeAll(async () => {
    child = spawn(process.execPath, ["server/backup-server.mjs"], {
      env: { ...process.env, MYLEDGER_KEY: key, MYLEDGER_FOLDER: folder, PORT: "0" },
    });
    url = await new Promise((resolve, reject) => {
      child.stdout!.on("data", (d) => {
        const found = /http:\/\/localhost:\d+/.exec(String(d));
        if (found) resolve(found[0]);
      });
      child.on("exit", () => reject(new Error("The server stopped")));
    });
  });
  afterAll(() => {
    child.removeAllListeners("exit");
    child.kill();
    rmSync(folder, { recursive: true, force: true });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("stores a backup that restores the book", async () => {
    const server = await checkServer({ url, key: ` ${key} ` });
    const book = planBackup(busy("आशा K"), { to: "server", server });
    await sendBackup(book, PROFILE, at);
    await sendBackup(book, PROFILE, at);
    const names = readdirSync(folder);
    expect(names.map((n) => n.normalize())).toEqual([`myledger-backup-आशा-K-${month}-3f0c9a52.json`]);
    expect((await readBackup(readFileSync(join(folder, names[0]!), "utf8"))).entries).toEqual(book.entries);
  });

  it("replaces this month's file, keeps other people's, and locks it when a password is set", async () => {
    const server = await checkServer({ url, key });
    const mine = planBackup(busy(), { to: "server", server });
    const read = (id: string) => readFileSync(join(folder, `myledger-backup-Asha-${month}-${id}.json`), "utf8");
    await sendBackup(mine, "aaaaaaaa-1", at);
    await sendBackup({ ...mine, entries: [] }, "bbbbbbbb-2", at);
    await sendBackup(planBackup(mine, { password: "blue kettle" }), "aaaaaaaa-1", at);
    expect(read("aaaaaaaa")).not.toContain("Market");
    expect((await readBackup(read("aaaaaaaa"), "blue kettle")).entries).toEqual(mine.entries);
    expect((await readBackup(read("bbbbbbbb"))).entries).toEqual([]);
  });

  it("explains what went wrong, and never sends without a connected server", async () => {
    const book = busy();
    await expect(sendBackup(book, PROFILE, at)).rejects.toThrow("Connect your server");
    const connected = planBackup(book, { to: "server", server: { url: `${url}/`, key } });
    await expect(sendBackup(planBackup(connected, { to: "email" }), PROFILE, at)).rejects.toThrow("Connect your server");
    vi.stubGlobal("fetch", async () => { throw new TypeError("offline"); });
    await expect(sendBackup(connected, PROFILE, at)).rejects.toThrow("could not be reached");
    vi.stubGlobal("fetch", async () => new Response("", { status: 507 }));
    await expect(sendBackup(connected, PROFILE, at)).rejects.toThrow("(507)");
  });

  it("refuses a wrong key, unsafe names and other actions", async () => {
    await expect(checkServer({ url, key: "wrong" })).rejects.toThrow("did not accept the key");
    const headers = { authorization: `Bearer ${key}` };
    const before = readdirSync(folder);
    for (const name of ["..%2F..%2Fescape.json", "notes.txt", "myledger-backup-..%5Cx.json", "myledger-backup-a.json.exe", "%E0%A4%A"]) {
      expect((await fetch(`${url}/${name}`, { method: "PUT", headers, body: "{}" })).status, name).toBe(400);
    }
    expect((await fetch(`${url}/myledger-backup-a.json`, { method: "DELETE", headers })).status).toBe(405);
    expect((await fetch(`${url}/myledger-backup-a.json`, { headers })).status).toBe(405);
    expect(readdirSync(folder)).toEqual(before);
  });

  it("only allows MyLedger's own address to call it from a browser", async () => {
    const answer = await fetch(url, { method: "OPTIONS", headers: { origin: "https://evil.example" } });
    expect([answer.status, answer.headers.get("access-control-allow-origin")]).toEqual([204, SITE]);
  });

  it("needs a safe address", async () => {
    await expect(checkServer({ url: "http://192.168.1.5", key })).rejects.toThrow("https://");
    await expect(checkServer({ url: "my pc", key })).rejects.toThrow("full address");
    await expect(checkServer({ url: "https://me:pw@pc.example", key })).rejects.toThrow("own box");
  });
});

it("names backup files safely", () => {
  expect(backupName("../../Asha / K:", PROFILE, "2026-12")).toBe("myledger-backup-Asha-K-2026-12-3f0c9a52.json");
  expect(backupName("***", PROFILE, "2026-12")).toBe("myledger-backup-2026-12-3f0c9a52.json");
});
