import { createHash } from "node:crypto";

interface File {
  id: string;
  name: string;
  description?: string;
  mimeType?: string;
  parents?: string[];
  appProperties: Record<string, string>;
  modifiedTime: string;
  text?: string;
  trashed?: boolean;
}

/** Stands in for Google: its sign-in service, and enough of Drive to hold files. */
export class FakeGoogle {
  files: File[] = [];
  tokenRequests: Record<string, string>[] = [];
  /** Every call to Drive, such as "PUT upload" */
  calls: string[] = [];
  valid = new Set<string>();
  ended = false;
  full = false;
  private uploads = new Map<string, Partial<File>>();
  private count = 0;

  get copies(): File[] {
    return this.files.filter((f) => f.appProperties.myledger === "copy");
  }

  token(form: URLSearchParams): Response {
    this.tokenRequests.push(Object.fromEntries(form));
    if (this.ended) return Response.json({ error: "invalid_grant" }, { status: 400 });
    const token = `access-${++this.count}`;
    this.valid.add(token);
    return Response.json({
      access_token: token, expires_in: 3599, scope: "https://www.googleapis.com/auth/drive.file",
      ...(form.has("code") && { refresh_token: `lasting-${this.count}` }),
    });
  }

  drive(method: string, address: string, headers: Headers, content: string): Response {
    const url = new URL(address);
    const id = url.pathname.split("/files/")[1];
    const upload = url.pathname.startsWith("/upload/");
    this.calls.push(`${method} ${upload ? "upload" : id ? "file" : "files"}`);
    if (!this.valid.has(headers.get("authorization")?.replace("Bearer ", "") ?? "")) {
      return Response.json({ error: { code: 401 } }, { status: 401 });
    }
    const existing = id === undefined ? undefined : this.files.find((f) => f.id === id);
    if (id !== undefined && !existing) return Response.json({ error: { code: 404 } }, { status: 404 });
    const modifiedTime = new Date().toISOString();

    if (upload && method === "PUT") {
      const key = url.searchParams.get("upload_id")!;
      const details = this.uploads.get(key)!;
      this.uploads.delete(key);
      const file = this.files.find((f) => f.id === details.id);
      // Nothing appears or changes in Drive until the whole file has arrived.
      if (file) Object.assign(file, details, { text: content, modifiedTime });
      else this.files.push({ ...(details as File), id: `file-${++this.count}`, text: content, modifiedTime });
      return Response.json({ id: file?.id ?? this.files.at(-1)!.id });
    }
    if (upload) {
      if (this.full) return Response.json({ error: { errors: [{ reason: "storageQuotaExceeded" }] } }, { status: 403 });
      const key = `upload-${++this.count}`;
      this.uploads.set(key, { ...JSON.parse(content), ...(id && { id }) });
      return new Response(null, { headers: { location: `https://www.googleapis.com/upload/drive/v3/files?upload_id=${key}` } });
    }
    if (method === "POST") {
      const file = { ...JSON.parse(content), id: `file-${++this.count}`, modifiedTime };
      this.files.push(file);
      return Response.json({ id: file.id });
    }
    if (existing) {
      return url.searchParams.get("alt") === "media" ? new Response(existing.text) : Response.json({ trashed: Boolean(existing.trashed) });
    }
    const marks = [...url.searchParams.get("q")!.matchAll(/key='(\w+)' and value='([^']*)'/g)];
    return Response.json({
      files: this.files
        .filter((f) => !f.trashed && marks.every(([, key, value]) => f.appProperties[key!] === value))
        .sort((a, b) => (a.modifiedTime < b.modifiedTime ? 1 : -1))
        .map(({ text, trashed: _, ...f }) => ({ ...f, ...(text !== undefined && { md5Checksum: createHash("md5").update(text).digest("hex") }) })),
    });
  }
}
