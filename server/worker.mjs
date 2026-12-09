import { assets } from "./assets.mjs";
import "./pairing.mjs";
import { ARRANGEMENTS, DEFAULT_SETTINGS, MAX_LAMPS, MIN_LAMPS } from "../web/arrangements.js";

const emptyState = { ...DEFAULT_SETTINGS, litMask: 0, mask: 0, revision: 0, generation: 0 };
const columns = "lamp_count AS count, layout, COALESCE(lit_mask, lamp_mask) AS litMask, lamp_mask AS mask, revision, generation";
const baseHeaders = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "X-Robots-Tag": "noindex, nofollow",
};

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { ...baseHeaders, "Cache-Control": "private, no-store" },
  });
}

async function getState(db) {
  return await db.prepare(`SELECT ${columns} FROM ceremony WHERE id = 1`).first() ?? emptyState;
}

function conflict(state, error = "The ceremony changed. Check the current setup and try again.") {
  return json({ error, state }, 409);
}

async function setLamp(db, { lamp, generation }, lit) {
  if (!Number.isInteger(lamp) || lamp < MIN_LAMPS || lamp > MAX_LAMPS) {
    return json({ error: "Choose a valid lamp." }, 400);
  }

  const bit = 2 ** (lamp - 1);
  const lowerBit = bit % 256;
  const updated = await db.prepare(
    `INSERT INTO ceremony (id, lamp_mask, lit_mask, revision)
     SELECT 1, ?1 * ?6, ?2 * ?6, 1
     WHERE (?3 = 0 AND ?4 <= ?5 AND ?6 = 1) OR EXISTS (SELECT 1 FROM ceremony WHERE id = 1)
     ON CONFLICT(id) DO UPDATE SET
       lit_mask = (COALESCE(lit_mask, lamp_mask) & ~?2) | excluded.lit_mask,
       lamp_mask = (lamp_mask & ~?1) | excluded.lamp_mask,
       revision = revision + 1
     WHERE generation = ?3 AND ?4 <= lamp_count AND (COALESCE(lit_mask, lamp_mask) & ?2) != excluded.lit_mask
     RETURNING ${columns}`,
  ).bind(lowerBit, bit, generation, lamp, DEFAULT_SETTINGS.count, Number(lit)).first();

  if (updated) return json(updated);
  const state = await getState(db);
  if (state.generation !== generation) return conflict(state);
  if (lamp > state.count) return json({ error: "This lamp is outside the current setup.", state }, 400);
  return json(state);
}

async function applySettings(db, { count, layout, generation, revision, removeLit }) {
  if (!Number.isInteger(count) || count < MIN_LAMPS || count > MAX_LAMPS ||
      !ARRANGEMENTS.some(({ id }) => id === layout)) {
    return json({ error: "Choose a lamp count and arrangement from the setup." }, 400);
  }

  const keepBits = 2 ** count - 1;
  const updated = await db.prepare(
    `INSERT INTO ceremony (id, lamp_mask, lit_mask, lamp_count, layout, revision, generation)
     SELECT 1, 0, 0, ?1, ?2, 1, 1 WHERE (?3 = 0 AND ?4 = 0) OR EXISTS (SELECT 1 FROM ceremony WHERE id = 1)
     ON CONFLICT(id) DO UPDATE SET
       lit_mask = COALESCE(lit_mask, lamp_mask) & ?5,
       lamp_mask = lamp_mask & (?5 & 255),
       lamp_count = excluded.lamp_count,
       layout = excluded.layout,
       generation = generation + 1,
       revision = revision + 1
     WHERE revision = ?3 AND generation = ?4
       AND (?6 = 1 OR (COALESCE(lit_mask, lamp_mask) & ?5) = COALESCE(lit_mask, lamp_mask))
       AND (lamp_count != excluded.lamp_count OR layout != excluded.layout)
     RETURNING ${columns}`,
  ).bind(count, layout, revision, generation, keepBits, Number(removeLit === true)).first();

  if (updated) return json(updated);
  const state = await getState(db);
  if (state.count === count && state.layout === layout) return json(state);
  if (state.revision === revision && state.generation === generation && state.litMask > keepBits) {
    return conflict(state, "Confirm that the lamps outside the new count can be extinguished.");
  }
  return conflict(state);
}

async function setAllLamps(db, { revision, generation }, lit) {
  const initialMask = lit ? 2 ** DEFAULT_SETTINGS.count - 1 : 0;
  const targetMask = lit ? "((1 << lamp_count) - 1)" : "0";
  const updated = await db.prepare(
    `INSERT INTO ceremony (id, lamp_mask, lit_mask, revision, generation)
     SELECT 1, ?3 & 255, ?3, 1, 1
     WHERE (?1 = 0 AND ?2 = 0 AND ?3 > 0) OR EXISTS (SELECT 1 FROM ceremony WHERE id = 1)
     ON CONFLICT(id) DO UPDATE SET
       lamp_mask = ${targetMask} & 255, lit_mask = ${targetMask},
       revision = revision + 1, generation = generation + 1
     WHERE revision = ?1 AND generation = ?2 AND COALESCE(lit_mask, lamp_mask) != ${targetMask}
     RETURNING ${columns}`,
  ).bind(revision, generation, initialMask).first();
  if (updated) return json(updated);
  const state = await getState(db);
  return state.litMask === (lit ? 2 ** state.count - 1 : 0) ? json(state) : conflict(state);
}

async function update(request, db, pathname, origin) {
  if (!checkPost(request, origin)) {
    return json({ error: "Open the ceremony controls to make changes." }, 403);
  }

  const body = await request.json().catch(() => null);
  if (!body || !Number.isSafeInteger(body.generation) || body.generation < 0) {
    return json({ error: "Invalid ceremony state." }, 400);
  }
  if (pathname === "/api/light") return setLamp(db, body, true);
  if (pathname === "/api/lamp") {
    if (typeof body.lit !== "boolean") return json({ error: "Choose whether to light or extinguish the lamp." }, 400);
    return setLamp(db, body, body.lit);
  }
  if (!Number.isSafeInteger(body.revision) || body.revision < 0) {
    return json({ error: "Invalid ceremony revision." }, 400);
  }
  return pathname === "/api/settings" ? applySettings(db, body) : setAllLamps(db, body, pathname === "/api/light-all");
}

export default {
  async fetch(request, env) {
    const { origin, pathname } = new URL(request.url);
    try {
      const access = await handleAccess(request, env, origin, pathname);
      if (access) return access;
      const readsState = pathname === "/api/state" && request.method === "GET";
      const updatesState = ["/api/light", "/api/lamp", "/api/light-all", "/api/reset", "/api/settings"].includes(pathname) &&
        request.method === "POST";
      if (readsState || updatesState) {
        if (!organizerId(request, env)) return json({ error: "Organizer sign-in required." }, 401);
        if (readsState) return json(await getState(env.DB));
        return await update(request, env.DB, pathname, origin);
      }
    } catch (error) {
      console.error("Ceremony database request failed", error);
      return json({ error: "The ceremony is reconnecting. Please try again." }, 503);
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return json({ error: "Method not allowed." }, 405);
    }

    let route = pathname;
    if (["/", "/display", "/display/"].includes(pathname)) route = "/display.html";
    if (["/control", "/control/", "/index.html"].includes(pathname)) {
      if (env.LOCAL_AUTH && !organizerId(request, env)) {
        return new Response(null, {
          status: 303, headers: { ...baseHeaders, Location: "/organizer", "Cache-Control": "private, no-store" },
        });
      }
      route = "/index.html";
    }
    if (["/pair", "/pair/"].includes(pathname)) route = "/pair.html";
    if (["/organizer", "/organizer/"].includes(pathname) && env.LOCAL_AUTH) {
      if (organizerId(request, env)) {
        return new Response(null, {
          status: 303, headers: { ...baseHeaders, Location: "/control", "Cache-Control": "private, no-store" },
        });
      }
      route = "/organizer.html";
    }
    const asset = Object.hasOwn(assets, route) && assets[route];
    if (!asset) return new Response("Page not found.", { status: 404, headers: baseHeaders });
    const [type, content] = asset;
    return new Response(request.method === "HEAD" ? null : content, {
      headers: {
        ...baseHeaders,
        "Content-Type": type,
        "Cache-Control": route.startsWith("/images/") ? "private, max-age=3600" : "private, no-cache",
        "Content-Security-Policy": "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; style-src 'self'; script-src 'self'",
      },
    });
  },
};
