const pairingAlphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const codeLifetime = 5 * 60;
const displayLifetime = 12 * 60 * 60;
const attemptLimit = 8;
const screenCookie = "ceremony_screen";
const organizerCookie = "ceremony_organizer";

const currentTime = () => Math.floor(Date.now() / 1000);
const toHex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
const randomToken = () => toHex(crypto.getRandomValues(new Uint8Array(32)));
const hash = async (value) => toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));

function sameValue(left, right) {
  if (left.length !== right.length) return false;
  let differences = 0;
  for (let i = 0; i < left.length; i++) differences |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return differences === 0;
}

function readCookie(request, name) {
  return request.headers.get("Cookie")?.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(name + "="))?.slice(name.length + 1) ?? "";
}

function withCookie(request, data, name, token, path, maxAge) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  const response = json(data);
  response.headers.set("Set-Cookie", name + "=" + token + "; Path=" + path + "; Max-Age=" + maxAge +
    "; HttpOnly; SameSite=Strict" + secure);
  return response;
}

function viewerId(request, env) {
  if (env.LOCAL_AUTH) return "local";
  return request.headers.get("oai-authenticated-user-id") || null;
}

function organizerId(request, env) {
  if (!env.LOCAL_AUTH) return viewerId(request, env);
  return sameValue(readCookie(request, organizerCookie), env.LOCAL_AUTH.session) ? "local" : null;
}

function checkPost(request, origin) {
  return request.headers.get("Origin") === origin &&
    /^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type") ?? "");
}

async function pairingStatus(env, owner) {
  const row = await env.DB.prepare(
    `SELECT code_owner, code_expires, attempts, display_owner, display_expires
     FROM display_pairing WHERE id = 1`,
  ).first();
  const now = currentTime();
  return {
    paired: row?.display_owner === owner && row.display_expires > now,
    codeExpires: row?.code_owner === owner && row.code_expires > now && row.attempts < attemptLimit
      ? row.code_expires : 0,
  };
}

async function issueCode(env, owner) {
  const code = Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => pairingAlphabet[byte & 31]).join("");
  const codeHash = await hash(code);
  const expires = currentTime() + codeLifetime;
  await env.DB.prepare(
    `INSERT INTO display_pairing (id, code_hash, code_owner, code_expires, attempts)
     VALUES (1, ?1, ?2, ?3, 0)
     ON CONFLICT(id) DO UPDATE SET code_hash = excluded.code_hash, code_owner = excluded.code_owner,
       code_expires = excluded.code_expires, attempts = 0
     RETURNING id`,
  ).bind(codeHash, owner, expires).first();
  return json({ code: code.slice(0, 4) + "-" + code.slice(4), codeExpires: expires });
}

async function redeemCode(request, env, owner) {
  const body = await request.json().catch(() => null);
  const code = typeof body?.code === "string" && body.code.length <= 32
    ? body.code.toUpperCase().replace(/[\s-]/g, "") : "";
  if (code.length !== 8 || !Array.from(code).every((char) => pairingAlphabet.includes(char))) {
    return json({ error: "Enter all eight characters from the tablet." }, 400);
  }
  const token = randomToken();
  const [codeHash, tokenHash] = await Promise.all([hash(code), hash(token)]);
  const now = currentTime();
  const row = await env.DB.prepare(
    `UPDATE display_pairing SET
       attempts = attempts + 1,
       display_hash = CASE WHEN code_hash = ?1 THEN ?2 ELSE display_hash END,
       display_owner = CASE WHEN code_hash = ?1 THEN ?3 ELSE display_owner END,
       display_expires = CASE WHEN code_hash = ?1 THEN ?4 ELSE display_expires END,
       code_expires = CASE WHEN code_hash = ?1 THEN 0 ELSE code_expires END,
       code_hash = CASE WHEN code_hash = ?1 THEN NULL ELSE code_hash END
     WHERE id = 1 AND code_hash IS NOT NULL AND code_owner = ?3 AND code_expires > ?5 AND attempts < ?6
     RETURNING display_hash = ?2 AS accepted, attempts`,
  ).bind(codeHash, tokenHash, owner, now + displayLifetime, now, attemptLimit).first();
  if (row?.accepted) return withCookie(request, { paired: true }, screenCookie, token, "/api/display", displayLifetime);
  if (!row || row.attempts >= attemptLimit) return json({ error: "Generate a fresh pairing code on the tablet." }, 410);
  return json({ error: "That code did not match. Check the code on the tablet." }, 400);
}

async function pairedDisplay(request, env, owner) {
  const token = readCookie(request, screenCookie);
  if (!owner || !/^[a-f0-9]{64}$/.test(token)) return false;
  return !!await env.DB.prepare(
    `SELECT id FROM display_pairing
     WHERE id = 1 AND display_hash = ?1 AND display_owner = ?2 AND display_expires > ?3`,
  ).bind(await hash(token), owner, currentTime()).first();
}

async function handleAccess(request, env, origin, pathname) {
  const method = request.method;
  if (pathname === "/api/display/state" && method === "GET") {
    if (!await pairedDisplay(request, env, viewerId(request, env))) {
      return json({ error: "Pair this screen to view the ceremony." }, 401);
    }
    return json(await getState(env.DB));
  }
  if (pathname === "/api/pairing/status" && method === "GET") {
    const owner = organizerId(request, env);
    if (!owner) return json({ error: "Organizer sign-in required." }, 401);
    return json(await pairingStatus(env, owner));
  }

  if (method !== "POST" || !["/api/organizer/login", "/api/pairing/code", "/api/pairing/disconnect", "/api/display/pair"].includes(pathname)) {
    return null;
  }
  if (!checkPost(request, origin)) return json({ error: "Open this site to continue." }, 403);

  if (pathname === "/api/organizer/login") {
    const auth = env.LOCAL_AUTH;
    if (!auth) return json({ error: "Use ChatGPT sign-in to open this site." }, 404);
    const body = await request.json().catch(() => null);
    const code = body?.code;
    if (typeof code !== "string" || code.length !== 6 || /[^0-9]/.test(code)) {
      return json({ error: "Enter the six-digit organizer code." }, 400);
    }
    const retryAfter = auth.beginAttempt(env.LOCAL_CLIENT);
    if (retryAfter) {
      const response = json({ error: "Too many attempts. Try again in " + retryAfter + " seconds." }, 429);
      response.headers.set("Retry-After", String(retryAfter));
      return response;
    }
    if (!sameValue(await hash(code), auth.codeHash)) {
      return json({ error: "That code did not match. Check the code on the ceremony computer." }, 401);
    }
    auth.clearAttempts(env.LOCAL_CLIENT);
    return withCookie(request, { organizer: true }, organizerCookie, auth.session, "/", displayLifetime);
  }

  if (pathname === "/api/display/pair") {
    const owner = viewerId(request, env);
    return owner ? redeemCode(request, env, owner) : json({ error: "Sign in to pair this display." }, 401);
  }

  const owner = organizerId(request, env);
  if (!owner) return json({ error: "Organizer sign-in required." }, 401);
  if (pathname === "/api/pairing/code") return issueCode(env, owner);

  await env.DB.prepare(
    `UPDATE display_pairing SET code_hash = NULL, code_owner = NULL, code_expires = 0, attempts = 0,
       display_hash = NULL, display_owner = NULL, display_expires = 0 WHERE id = 1 RETURNING id`,
  ).first();
  return json({ paired: false, codeExpires: 0 });
}
