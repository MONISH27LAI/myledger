import { BookError } from "../core/book";

/**
 * Google Drive. The phone talks to Drive directly, so records never pass through
 * MyLedger's own site. The site only runs functions/api/google.ts, which swaps
 * sign-in codes for keys because Google requires a secret for that step.
 */

/** Lets MyLedger see only the files it made, and nothing else in the person's Drive. */
const SCOPE = "https://www.googleapis.com/auth/drive.file";
const FILES = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const FOLDER_TYPE = "application/vnd.google-apps.folder";
const HELPER = "./api/google";

export class AccessEndedError extends BookError {}

class DriveError extends BookError {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** What one device keeps in Drive: the whole book, as an ordinary backup file. */
export interface DriveCopy {
  id: string;
  /** Changes whenever the contents do */
  md5Checksum: string;
  modifiedTime: string;
  /** Whose book it is */
  description: string;
  appProperties: { book: string; device: string; on: string };
}

async function reach(url: string, init?: RequestInit): Promise<Response> {
  try {
    // Without a limit, one request that never ends would hold up every later one.
    return await fetch(url, { ...init, signal: AbortSignal.timeout(120_000) });
  } catch {
    throw new BookError("There is no connection right now.");
  }
}

async function helper<T>(body?: object): Promise<T> {
  const response = await reach(
    HELPER,
    body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
  );
  // A host without the helper answers with a web page.
  const answer = response.headers.get("content-type")?.includes("json")
    ? await response.json()
    : { error: "not-set-up" };
  if (!answer.error) return answer as T;
  if (answer.error === "ended") {
    throw new AccessEndedError("Google has ended MyLedger's access. Connect Google Drive again.");
  }
  if (answer.error === "not-set-up") {
    throw new BookError("Google Drive is not set up at this address. Choose another place for now.");
  }
  throw new BookError("Google did not accept that. Try again.");
}

// ---------------------------------------------------------------------------
// Signing in. The page leaves for Google and comes back, which locks the app, so
// what is needed to finish waits in localStorage: none of it opens anything alone.

const PENDING = "myledger-google";
const PENDING_MS = 15 * 60_000;

/** Who the sign-in is for: a profile id, or "restore" on a phone without an account. */
interface Returned {
  purpose: string;
  code: string | null;
  verifier: string;
}

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

export async function connectGoogle(purpose: string): Promise<void> {
  const { clientId } = await helper<{ clientId: string }>();
  const state = random();
  const verifier = random();
  const challenge = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  localStorage.setItem(PENDING, JSON.stringify({ purpose, state, verifier, at: Date.now() }));
  location.assign(
    `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      client_id: clientId,
      redirect_uri: `${location.origin}/`,
      response_type: "code",
      scope: SCOPE,
      // "offline" and "consent" are what make Google issue a lasting key.
      access_type: "offline",
      prompt: "select_account consent",
      state,
      code_challenge: base64url(challenge),
      code_challenge_method: "S256",
    })}`,
  );
}

let returned: Returned | "lost" | undefined;

/** Call once as the page opens, before anything is drawn. */
export function readGoogleReturn(): void {
  const query = new URLSearchParams(location.search);
  const state = query.get("state");
  if (!state || !(query.has("code") || query.has("error"))) return;
  history.replaceState(null, "", location.pathname);
  const saved = localStorage.getItem(PENDING);
  localStorage.removeItem(PENDING);
  const pending = saved ? JSON.parse(saved) : null;
  returned =
    pending?.state === state && Date.now() - pending.at < PENDING_MS
      ? { purpose: pending.purpose, code: query.get("code"), verifier: pending.verifier }
      : "lost";
}

export function googleReturnFor(): string | undefined {
  return returned === "lost" ? "lost" : returned?.purpose;
}

/** Finishes the sign-in once. A code works a single time, so later calls get nothing. */
export function claimGoogleReturn(purpose: string): Promise<string> | undefined {
  if (!returned || returned === "lost" || returned.purpose !== purpose) return;
  const { code, verifier } = returned;
  returned = undefined;
  return finish(code, verifier);
}

async function finish(code: string | null, verifier: string): Promise<string> {
  if (!code) throw new BookError("Google Drive was not connected.");
  const keys = await helper<Keys & { refreshToken?: string; scope?: string }>({ code, verifier });
  if (!keys.refreshToken || !keys.scope?.split(" ").includes(SCOPE)) {
    throw new BookError("MyLedger needs permission to save its own files in Google Drive. Connect again and allow it.");
  }
  remember(keys.refreshToken, keys);
  return keys.refreshToken;
}

// ---------------------------------------------------------------------------
// Access keys last about an hour and stay in memory only.

interface Keys {
  accessToken: string;
  expiresIn: number;
}

const keyring = new Map<string, { token: string; until: number }>();

function remember(refreshToken: string, { accessToken, expiresIn }: Keys): string {
  keyring.set(refreshToken, { token: accessToken, until: Date.now() + (expiresIn - 60) * 1000 });
  return accessToken;
}

async function accessToken(refreshToken: string, renew: boolean): Promise<string> {
  const known = keyring.get(refreshToken);
  if (known && !renew && known.until > Date.now()) return known.token;
  return remember(refreshToken, await helper<Keys>({ refreshToken }));
}

async function drive(refreshToken: string, url: string, init: RequestInit = {}): Promise<Response> {
  for (let renew = false; ; renew = true) {
    const token = await accessToken(refreshToken, renew);
    const response = await reach(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` } });
    if (response.ok) return response;
    if (response.status === 401 && !renew) continue;
    const answer = await response.json().catch(() => null);
    throw new DriveError(
      answer?.error?.errors?.[0]?.reason === "storageQuotaExceeded"
        ? "Your Google Drive is full."
        : `Google Drive did not accept the request (${response.status}).`,
      response.status,
    );
  }
}

const json = (method: string, body: object): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

async function find<T>(refreshToken: string, marks: Record<string, string>, fields: string): Promise<T[]> {
  const query = Object.entries(marks).map(([key, value]) => `appProperties has { key='${key}' and value='${value}' }`);
  const response = await drive(
    refreshToken,
    `${FILES}?${new URLSearchParams({
      q: [...query, "trashed = false"].join(" and "),
      orderBy: "modifiedTime desc",
      pageSize: "100",
      fields: `files(${fields})`,
    })}`,
    // The browser must not answer this from its own store.
    { cache: "no-store" },
  );
  return (await response.json()).files ?? [];
}

async function folder(refreshToken: string): Promise<string> {
  const marks = { myledger: "folder" };
  const [existing] = await find<{ id: string }>(refreshToken, marks, "id");
  if (existing) return existing.id;
  const made = await drive(
    refreshToken,
    `${FILES}?fields=id`,
    json("POST", { name: "MyLedger", mimeType: FOLDER_TYPE, appProperties: marks }),
  );
  return (await made.json()).id;
}

/** Every device's copy, newest first. */
export const listCopies = (refreshToken: string) =>
  find<DriveCopy>(refreshToken, { myledger: "copy" }, "id,md5Checksum,modifiedTime,description,appProperties");

export async function readCopy(refreshToken: string, id: string): Promise<string> {
  return (await drive(refreshToken, `${FILES}/${encodeURIComponent(id)}?alt=media`, { cache: "no-store" })).text();
}

/** False once the person has deleted the file, or connected another Google account. */
export async function isCopyThere(refreshToken: string, id: string): Promise<boolean> {
  try {
    const response = await drive(refreshToken, `${FILES}/${encodeURIComponent(id)}?fields=trashed`, { cache: "no-store" });
    return !(await response.json()).trashed;
  } catch (error) {
    if (error instanceof DriveError && error.status === 404) return false;
    throw error;
  }
}

/** Replaces this device's copy, or makes it when there is no `id` yet. Returns the id. */
export async function saveCopy(
  refreshToken: string,
  id: string | undefined,
  copy: { name: string; text: string } & Pick<DriveCopy, "description" | "appProperties">,
): Promise<string> {
  const { name, text, description } = copy;
  const appProperties = { myledger: "copy", ...copy.appProperties };
  const start = id
    ? await drive(refreshToken, `${UPLOAD}/${encodeURIComponent(id)}?uploadType=resumable&fields=id`, json("PATCH", { name, description, appProperties }))
    : await drive(
        refreshToken,
        `${UPLOAD}?uploadType=resumable&fields=id`,
        json("POST", { name, description, appProperties, mimeType: "application/json", parents: [await folder(refreshToken)] }),
      );
  // Drive swaps the file in only when all of it has arrived, so a dropped
  // connection cannot leave half a copy.
  const place = start.headers.get("location");
  if (!place) throw new BookError("Google Drive did not start the upload. Try again.");
  const done = await drive(refreshToken, place, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: text,
  });
  return (await done.json()).id;
}
