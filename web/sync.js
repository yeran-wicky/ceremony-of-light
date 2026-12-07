import { ARRANGEMENTS, MAX_LAMPS, MIN_LAMPS } from "./arrangements.js";

export const isLit = (lamp, state) => Math.floor((state?.litMask ?? 0) / 2 ** (lamp - 1)) % 2 === 1;

export async function ceremonyRequest(path, data) {
  const options = { cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(6000) };
  if (data) {
    options.method = "POST";
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify(data);
  }
  const response = await fetch(path, options);
  if (!(response.headers.get("Content-Type") ?? "").includes("application/json")) {
    if ([401, 403].includes(response.status)) return { response, body: { error: "Sign in to continue." } };
    throw new Error("The ceremony could not connect.");
  }
  return { response, body: await response.json() };
}

export function connectCeremony(onState, onConnection, interval, path = "/api/state") {
  let state;
  let connection = "connecting";
  let timer;
  let polling = false;

  function receive(next) {
    if (!next || !Number.isSafeInteger(next.litMask) || !Number.isInteger(next.count) ||
        next.count < MIN_LAMPS || next.count > MAX_LAMPS ||
        next.litMask < 0 || next.litMask >= 2 ** next.count ||
        !ARRANGEMENTS.some(({ id }) => id === next.layout) ||
        !Number.isSafeInteger(next.revision) || !Number.isSafeInteger(next.generation)) {
      throw new Error("Invalid ceremony response");
    }
    if (state && next.revision <= state.revision) return;
    const previous = state;
    state = next;
    onState(state, previous);
  }

  function setConnection(next) {
    if (connection === next) return;
    connection = next;
    onConnection(next);
  }

  async function refresh() {
    if (polling) return;
    clearTimeout(timer);
    polling = true;
    try {
      const { response, body } = await ceremonyRequest(path);
      if ([401, 403].includes(response.status)) {
        state = undefined;
        setConnection("unauthorized");
        return;
      }
      if (!response.ok) throw new Error("The ceremony could not connect.");
      receive(body);
      setConnection("online");
    } catch {
      setConnection("offline");
    } finally {
      polling = false;
      timer = setTimeout(refresh, document.hidden ? 4300 : interval);
    }
  }

  window.addEventListener("online", refresh);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void refresh(); });
  void refresh();
  return { receive, refresh, setConnection };
}
