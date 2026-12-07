import { ceremonyRequest } from "./sync.js";

const get = (id) => document.getElementById(id);
const dialog = get("pairing-dialog");
const generate = get("generate-code");
const disconnect = get("disconnect-display");
const status = get("pairing-status");
const error = get("pairing-error");
const codeBox = get("pairing-code-box");
const expires = get("pairing-expiry");
let codeExpiry;
let codeVisibleUntil = 0;
let pollTimer;
let statusSequence = 0;
let busy = false;

function showCodeTimer() {
  const remaining = Math.min(codeVisibleUntil, codeExpiry ?? 0) - Math.floor(Date.now() / 1000);
  codeBox.hidden = remaining <= 0;
  if (remaining <= 0) {
    get("pairing-code").value = "";
    return;
  }
  const minutes = Math.floor(remaining / 60);
  expires.textContent = "Expires in " + minutes + ":" + String(remaining % 60).padStart(2, "0");
}

async function refresh() {
  if (!dialog.open || busy) return;
  const sequence = ++statusSequence;
  try {
    const { response, body } = await ceremonyRequest("/api/pairing/status");
    if (sequence !== statusSequence || !dialog.open) return;
    if (!response.ok) throw new Error(body.error || "Pairing status is unavailable.");
    if (codeVisibleUntil !== body.codeExpires) codeVisibleUntil = 0;
    codeExpiry = body.codeExpires;
    showCodeTimer();
    status.textContent = body.paired ? "Display paired" : "Waiting for a display";
    disconnect.hidden = !body.paired && !body.codeExpires;
    disconnect.textContent = body.paired ? "Disconnect display" : "Cancel code";
  } catch {
    if (sequence === statusSequence && dialog.open) status.textContent = "Pairing status unavailable.";
  }
}

async function changePairing(action) {
  if (busy) return;
  busy = true;
  statusSequence++;
  error.textContent = "";
  generate.disabled = true;
  disconnect.disabled = true;
  try {
    const { response, body } = await ceremonyRequest("/api/pairing/" + action, {});
    if (!response.ok) throw new Error(body.error || "Pairing could not be updated.");
    if (action === "code" && dialog.open) {
      codeExpiry = body.codeExpires;
      codeVisibleUntil = body.codeExpires;
      get("pairing-code").value = body.code;
    } else {
      codeVisibleUntil = 0;
    }
    showCodeTimer();
  } catch (failure) {
    error.textContent = failure.message;
  } finally {
    busy = false;
    generate.disabled = false;
    disconnect.disabled = false;
    void refresh();
  }
}

get("open-pairing").addEventListener("click", () => {
  status.textContent = "Checking display…";
  error.textContent = "";
  dialog.showModal();
  void refresh();
  pollTimer = setInterval(() => {
    showCodeTimer();
    void refresh();
  }, 1200);
});

dialog.addEventListener("close", () => {
  clearInterval(pollTimer);
  codeVisibleUntil = 0;
  showCodeTimer();
});
generate.addEventListener("click", () => void changePairing("code"));
disconnect.addEventListener("click", () => void changePairing("disconnect"));
