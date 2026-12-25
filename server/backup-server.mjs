/**
 * An optional place for automatic backups: a small server for your own PC or
 * machine. It needs only Node.js, and saves each backup as a file in a folder.
 *
 *   MYLEDGER_KEY=<a long random key> node server/backup-server.mjs
 *
 * Phones only send to https:// addresses, so put it behind something that provides
 * one. The README explains how.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join, resolve } from "node:path";

const {
  MYLEDGER_KEY: key = "",
  MYLEDGER_FOLDER: folder = "myledger-backups",
  MYLEDGER_APP: app = "https://myledgerbook.pages.dev",
  PORT: port = "8484",
} = process.env;

const MAX_BYTES = 50 * 1024 * 1024;
const NAME = /^myledger-backup-[\p{L}\p{M}\p{N}-]{1,120}\.json$/u;

if (key.length < 20) {
  console.error("Set MYLEDGER_KEY to a random key of at least 20 characters.");
  process.exit(1);
}
mkdirSync(folder, { recursive: true });

const digest = (text) => createHash("sha256").update(text).digest();
const allowed = (header = "") => timingSafeEqual(digest(header), digest(`Bearer ${key}`));

async function readBody(request) {
  const parts = [];
  let size = 0;
  for await (const part of request) {
    size += part.length;
    if (size > MAX_BYTES) return null;
    parts.push(part);
  }
  return Buffer.concat(parts);
}

async function answer(request) {
  if (request.method === "OPTIONS") return 204;
  if (!allowed(request.headers.authorization)) return 401;
  let name;
  try {
    name = decodeURIComponent(new URL(request.url, "http://localhost").pathname.split("/").pop());
  } catch {
    return 400;
  }
  if (request.method === "GET" && !name) return 200;
  if (request.method !== "PUT") return 405;
  if (!NAME.test(name)) return 400;
  const body = await readBody(request);
  if (!body) return 413;
  // Written beside the old file and then swapped in, so a crash cannot leave half a backup.
  const target = join(folder, name);
  await writeFile(`${target}.part`, body, { mode: 0o600 });
  await rename(`${target}.part`, target);
  console.log(new Date().toISOString(), "saved", name);
  return 204;
}

createServer(async (request, response) => {
  let status = 500;
  try {
    status = await answer(request);
  } catch (error) {
    console.error(error);
  }
  response.writeHead(status, {
    "access-control-allow-origin": app,
    "access-control-allow-headers": "authorization, content-type",
    "access-control-allow-methods": "GET, PUT",
    "access-control-max-age": "3600",
    vary: "origin",
    ...(status === 413 && { connection: "close" }),
  });
  response.end();
}).listen(Number(port), "127.0.0.1", function () {
  console.log(`Saving MyLedger backups in ${resolve(folder)}, listening on http://localhost:${this.address().port}`);
});
