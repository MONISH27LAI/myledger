import { BookError, type BackupPlan, type Book } from "../core/book";
import { today } from "../core/dates";
import { writeBackup } from "./backup";

type Server = NonNullable<BackupPlan["server"]>;

/** Characters that file systems refuse are left out. The id keeps two people with one name apart. */
export function backupName(name: string, profileId: string, month: string): string {
  const safe = name.replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
  return ["myledger-backup", safe, month, profileId.slice(0, 8)].filter(Boolean).join("-") + ".json";
}

/** Sends a full backup to the server this person connected, without needing a tap. */
export async function sendBackup(book: Book, profileId: string, at: string): Promise<void> {
  const { to, server, password } = book.backup;
  if (to !== "server" || !server) throw new BookError("Connect your server first.");
  const name = backupName(book.settings.name, profileId, today().slice(0, 7));
  await callServer(server, "PUT", name, await writeBackup(book, at, password));
}

/** Checks the address and key before they are saved. */
export async function checkServer({ url, key }: Server): Promise<Server> {
  let address: URL;
  try {
    address = new URL(url.trim());
  } catch {
    throw new BookError("Enter the server's full address, starting with https://.");
  }
  if (address.protocol !== "https:" && address.hostname !== "localhost") {
    throw new BookError("The address must start with https://, so nobody can read your records on the way.");
  }
  if (address.username || address.password) throw new BookError("Put the key in its own box, not in the address.");
  const server = { url: `${address.origin}${address.pathname.replace(/\/*$/, "/")}`, key: key.trim() };
  await callServer(server, "GET", "");
  return server;
}

async function callServer(server: Server, method: string, name: string, body?: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(server.url + encodeURIComponent(name), {
      method,
      body,
      headers: { authorization: `Bearer ${server.key}`, ...(body && { "content-type": "application/json" }) },
      credentials: "omit",
      signal: AbortSignal.timeout(120_000),
      redirect: "error",
    });
  } catch {
    throw new BookError("Your server could not be reached. Check that it is running and allows MyLedger's address.");
  }
  if (response.status === 401 || response.status === 403) throw new BookError("Your server did not accept the key.");
  if (!response.ok) throw new BookError(`Your server did not accept the backup (${response.status}).`);
}
