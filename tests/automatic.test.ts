import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { onRequest } from "../functions/api/google";
import { createBook, planBackup, saveEntry, type Book } from "../src/core/book";
import { today } from "../src/core/dates";
import { readBackup } from "../src/storage/backup";
import { backupName, checkServer, readBackupName, sendBackup } from "../src/storage/destinations";
import { AccessEndedError, listDriveBackups, readFromDrive } from "../src/storage/google";

const SITE = "https://myledgerbook.pages.dev";
const env = { GOOGLE_CLIENT_ID: "the-client", GOOGLE_CLIENT_SECRET: "the-secret" };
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

const ask = (body: unknown, headers: Record<string, string> = { origin: SITE }, settings: object = env) =>
  onRequest({
    request: new Request(`${SITE}/api/google`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) }),
    env: settings,
  });

/** Stands in for Google: its sign-in service and enough of Drive to hold files. */
class FakeGoogle {
  files: { id: string; name: string; mimeType: string; parents?: string[]; appProperties: Record<string, string>; text?: string }[] = [];
  tokenRequests: Record<string, string>[] = [];
  valid = new Set<string>();
  ended = false;
  full = false;
  private count = 0;

  fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input), `${SITE}/`);
    if (url.origin === SITE) {
      const headers = { ...(init.headers as object), ...(init.method === "POST" && { origin: SITE }) };
      return onRequest({ request: new Request(url, { ...init, headers }), env });
    }
    if (url.host === "oauth2.googleapis.com") {
      this.tokenRequests.push(Object.fromEntries(new URLSearchParams(String(init.body))));
      if (this.ended) return Response.json({ error: "invalid_grant" }, { status: 400 });
      const token = `access-${++this.count}`;
      this.valid.add(token);
      return Response.json({ access_token: token, expires_in: 3599, scope: "https://www.googleapis.com/auth/drive.file" });
    }
    const auth = new Headers(init.headers).get("authorization")?.replace("Bearer ", "") ?? "";
    if (!this.valid.has(auth)) return Response.json({ error: { code: 401 } }, { status: 401 });
    const id = url.pathname.split("/files/")[1];
    const body = typeof init.body === "string" && !url.searchParams.has("upload_id") ? JSON.parse(init.body) : null;
    if (url.pathname.startsWith("/upload/")) {
      if (url.searchParams.has("upload_id")) {
        this.files.find((f) => f.id === url.searchParams.get("upload_id"))!.text = String(init.body);
        return Response.json({});
      }
      if (this.full) return Response.json({ error: { errors: [{ reason: "storageQuotaExceeded" }] } }, { status: 403 });
      const file = id ? Object.assign(this.files.find((f) => f.id === id)!, body) : { id: `file-${++this.count}`, ...body };
      if (!id) this.files.push(file);
      return new Response(null, { headers: { location: `https://www.googleapis.com/upload/drive/v3/files?upload_id=${file.id}` } });
    }
    if (init.method === "POST") {
      const file = { id: `file-${++this.count}`, ...body };
      this.files.push(file);
      return Response.json({ id: file.id });
    }
    if (id) return new Response(this.files.find((f) => f.id === id)!.text);
    const marks = [...url.searchParams.get("q")!.matchAll(/key='(\w+)' and value='([^']*)'/g)];
    return Response.json({ files: this.files.filter((f) => marks.every(([, k, v]) => f.appProperties[k!] === v)) });
  };
}

describe("sign-in helper", () => {
  let google: FakeGoogle;
  beforeEach(() => {
    google = new FakeGoogle();
    vi.stubGlobal("fetch", google.fetch);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("tells the app its public id and never the secret", async () => {
    const answer = await onRequest({ request: new Request(`${SITE}/api/google`), env });
    expect(await answer.text()).toBe('{"clientId":"the-client"}');
    expect((await onRequest({ request: new Request(`${SITE}/api/google`), env: {} })).status).toBe(503);
  });

  it("swaps a code using the secret and the exact return address", async () => {
    const answer = await ask({ code: "one-time", verifier: "proof" });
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
    expect((await ask({ refreshToken: "k" }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await ask({ refreshToken: "k" }, {})).status).toBe(403);
    for (const bad of ["not json", "null", "[]", {}, { code: "x" }, { refreshToken: 5 }, { refreshToken: "" }]) {
      expect((await ask(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await ask({ refreshToken: "k".repeat(9000) })).status).toBe(413);
    expect(google.tokenRequests).toEqual([]);
  });

  it("says when access has ended", async () => {
    google.ended = true;
    const answer = await ask({ refreshToken: "k" });
    expect([answer.status, await answer.json()]).toEqual([401, { error: "ended" }]);
    expect(await (await ask({ code: "old", verifier: "v" })).json()).toEqual({ error: "refused" });
  });
});

describe("Google Drive backups", () => {
  let google: FakeGoogle;
  let key = 0;
  let book: Book;
  let refreshToken: string;
  beforeEach(() => {
    google = new FakeGoogle();
    vi.stubGlobal("fetch", google.fetch);
    refreshToken = `lasting-${++key}`;
    book = planBackup(busy(), { drive: { refreshToken } });
  });
  afterEach(() => vi.unstubAllGlobals());
  const backups = () => google.files.filter((f) => f.appProperties.myledger === "backup");

  it("saves a file that restores the book, in one folder", async () => {
    await sendBackup(book, PROFILE, at);
    const [listed] = await listDriveBackups(refreshToken);
    expect(listed!.name).toBe(`myledger-backup-Asha-${month}-3f0c9a52.json`);
    const restored = await readBackup(await readFromDrive(refreshToken, listed!.id));
    expect(restored.entries).toEqual(book.entries);
    expect(restored.lastBackupAt).toBe(at);
    const folder = google.files.find((f) => f.name === "MyLedger backups")!;
    expect(backups()[0]!.parents).toEqual([folder.id]);
    expect(google.tokenRequests).toHaveLength(1);
  });

  it("replaces this month's file and leaves other months and people alone", async () => {
    await sendBackup(book, PROFILE, at);
    backups()[0]!.appProperties.month = "2020-01";
    const before = backups()[0]!.text;
    await sendBackup(book, PROFILE, at);
    await sendBackup({ ...book, entries: [] }, PROFILE, at);
    await sendBackup(planBackup(busy("Ravi"), { drive: { refreshToken } }), "another-person", at);
    expect(backups()).toHaveLength(3);
    expect(backups()[0]!.text).toBe(before);
    expect(JSON.parse(backups()[1]!.text!).book.entries).toEqual([]);
    expect(google.files.filter((f) => f.name === "MyLedger backups")).toHaveLength(1);
  });

  it("locks the file when a password is set", async () => {
    await sendBackup(planBackup(book, { password: "blue kettle" }), PROFILE, at);
    expect(backups()[0]!.text).not.toContain("Market");
    expect((await readBackup(backups()[0]!.text!, "blue kettle")).entries).toEqual(book.entries);
  });

  it("renews an access key that Google stopped accepting", async () => {
    await sendBackup(book, PROFILE, at);
    google.valid.clear();
    await sendBackup(book, PROFILE, at);
    expect(google.tokenRequests).toHaveLength(2);
  });

  it("explains what went wrong", async () => {
    google.full = true;
    await expect(sendBackup(book, PROFILE, at)).rejects.toThrow("Drive is full");
    google.ended = true;
    google.valid.clear();
    await expect(sendBackup(book, PROFILE, at)).rejects.toBeInstanceOf(AccessEndedError);
    vi.stubGlobal("fetch", async () => { throw new TypeError("offline"); });
    await expect(sendBackup(book, PROFILE, at)).rejects.toThrow("no connection");
    vi.stubGlobal("fetch", async () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } }));
    await expect(sendBackup(planBackup(book, { drive: { refreshToken: "new" } }), PROFILE, at)).rejects.toThrow("not set up");
  });
});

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

  it("stores a backup that restores the book", async () => {
    const server = await checkServer({ url, key: ` ${key} ` });
    const book = planBackup(busy("आशा K"), { to: "server", server });
    await sendBackup(book, PROFILE, at);
    await sendBackup(book, PROFILE, at);
    const names = readdirSync(folder);
    expect(names.map((n) => n.normalize())).toEqual([`myledger-backup-आशा-K-${month}-3f0c9a52.json`]);
    expect((await readBackup(readFileSync(join(folder, names[0]!), "utf8"))).entries).toEqual(book.entries);
  });

  it("refuses a wrong key, unsafe names and other actions", async () => {
    await expect(checkServer({ url, key: "wrong" })).rejects.toThrow("did not accept the key");
    const headers = { authorization: `Bearer ${key}` };
    for (const name of ["..%2F..%2Fescape.json", "notes.txt", "myledger-backup-..%5Cx.json", "myledger-backup-a.json.exe", "%E0%A4%A"]) {
      expect((await fetch(`${url}/${name}`, { method: "PUT", headers, body: "{}" })).status, name).toBe(400);
    }
    expect((await fetch(`${url}/myledger-backup-a.json`, { method: "DELETE", headers })).status).toBe(405);
    expect((await fetch(`${url}/myledger-backup-a.json`, { headers })).status).toBe(405);
    expect(readdirSync(folder)).toHaveLength(1);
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

it("names backup files safely and reads the names back", () => {
  expect(readBackupName(backupName("Mary Ann", PROFILE, "2026-12"))).toEqual({ person: "Mary Ann", month: "2026-12" });
  expect(readBackupName(backupName("***", PROFILE, "2026-12"))).toEqual({ person: "", month: "2026-12" });
  expect(readBackupName("myledger-backup-2026-12-25.json")).toBeNull();
  expect(readBackupName("daybook-backup-Asha-2026-11-3f0c9a52.json")).toEqual({ person: "Asha", month: "2026-11" });
  expect(backupName("../../Asha / K:", PROFILE, "2026-12")).toBe("myledger-backup-Asha-K-2026-12-3f0c9a52.json");
  expect(backupName("***", PROFILE, "2026-12")).toBe("myledger-backup-2026-12-3f0c9a52.json");
});
