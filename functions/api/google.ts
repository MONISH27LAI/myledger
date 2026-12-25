/**
 * The only code that runs on MyLedger's site rather than on the phone (Cloudflare
 * Pages Functions). Google wants a secret whenever a sign-in code or a lasting key
 * is swapped for an access key, and a secret cannot be shipped inside a web page.
 *
 * It keeps nothing, logs nothing, and never receives anyone's records: the phone
 * sends those straight to Google.
 */

interface Env {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

const MAX_BODY = 8192;

const reply = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } });

const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0;

export async function onRequest({ request, env }: { request: Request; env: Env }): Promise<Response> {
  const { GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret } = env;
  if (!id || !secret) return reply({ error: "not-set-up" }, 503);
  if (request.method === "GET") return reply({ clientId: id });
  if (request.method !== "POST") return reply({ error: "not-allowed" }, 405);

  // Browsers always say which site a request comes from, and only ours may ask.
  const { origin } = new URL(request.url);
  if (request.headers.get("origin") !== origin) return reply({ error: "not-allowed" }, 403);

  const text = await request.text();
  if (text.length > MAX_BODY) return reply({ error: "refused" }, 413);
  let body: Record<string, unknown> | null = null;
  try {
    body = JSON.parse(text);
  } catch {
    // Answered below
  }

  const form = new URLSearchParams({ client_id: id, client_secret: secret });
  if (isText(body?.code) && isText(body.verifier)) {
    form.set("grant_type", "authorization_code");
    form.set("code", body.code);
    form.set("code_verifier", body.verifier);
    form.set("redirect_uri", `${origin}/`);
  } else if (isText(body?.refreshToken)) {
    form.set("grant_type", "refresh_token");
    form.set("refresh_token", body.refreshToken);
  } else {
    return reply({ error: "refused" }, 400);
  }

  let response: Response;
  let answer: Record<string, unknown>;
  try {
    response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", body: form });
    answer = await response.json();
  } catch {
    return reply({ error: "unavailable" }, 502);
  }
  if (!response.ok) {
    // For a lasting key this means the person, or Google, has withdrawn it.
    const ended = answer.error === "invalid_grant" && form.has("refresh_token");
    return reply({ error: ended ? "ended" : "refused" }, ended ? 401 : 502);
  }
  return reply({
    accessToken: answer.access_token,
    expiresIn: answer.expires_in,
    refreshToken: answer.refresh_token,
    scope: answer.scope,
  });
}
