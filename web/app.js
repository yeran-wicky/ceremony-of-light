import { ARRANGEMENTS, MAX_LAMPS, MIN_LAMPS, positionLamps } from "./arrangements.js";
import { lampArt, lampField, showLamp } from "./lamps.js";
import { ceremonyRequest, connectCeremony, isLit } from "./sync.js";

const get = (id) => document.getElementById(id);
const guestView = get("guest-view");
const setupView = get("setup-view");
const settingsFeedback = get("setup-feedback");
const feedback = get("control-feedback");
const input = get("lamp-count");
const confirmDialog = get("confirm-dialog");
const lightAll = get("light-all");
const apply = get("apply-setup");
const reset = get("open-reset");
const preview = lampField(get("preview-lamps"));
const tiles = [];
const layoutCards = [];
const lampChanges = new Map();
let state;
let draft;
let pending = false;
let connection = "connecting";
let confirmation;
let thumbnailsCount;

const idlePreview = "Preview changes before applying them to the LED display.";
const nameOf = (id) => ARRANGEMENTS.find((item) => item.id === id)?.name;
const lampLabel = (count) => count === 1 ? "1 lamp" : count + " lamps";

for (const arrangement of ARRANGEMENTS) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "arrangement-card";
  button.setAttribute("aria-pressed", "false");
  const thumbnail = document.createElement("span");
  thumbnail.className = "arrangement-thumbnail";
  thumbnail.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  label.textContent = arrangement.name;
  button.append(thumbnail, label);
  button.addEventListener("click", () => {
    draft.layout = arrangement.id;
    settingsFeedback.textContent = idlePreview;
    renderSetup();
  });
  get("arrangements").append(button);
  layoutCards.push({ button, thumbnail, id: arrangement.id });
}
get("arrangement-count").textContent = ARRANGEMENTS.length + " layouts";

function configureTiles(count) {
  for (const { button } of tiles.splice(count)) button.remove();
  while (tiles.length < count) {
    const lamp = tiles.length + 1;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "control-lamp";
    button.setAttribute("aria-label", "Lamp " + lamp);
    button.disabled = true;
    button.append(lampArt());
    const label = document.createElement("span");
    label.className = "lamp-number";
    label.textContent = "Lamp " + lamp;
    const status = document.createElement("span");
    status.className = "lamp-state";
    button.append(label, status);
    button.addEventListener("click", () => void tapLamp(lamp));
    get("control-lamps").append(button);
    tiles.push({ button, status });
  }
}

function displayedLit(lamp) {
  const change = lampChanges.get(lamp);
  if (change?.generation === state.generation) return change.lit;
  return isLit(lamp, state);
}

function renderControls(animate = false) {
  if (!state) return;
  configureTiles(state.count);
  const active = connection === "online" && !pending;
  let count = 0;
  tiles.forEach(({ button, status }, index) => {
    const lamp = index + 1;
    const lit = displayedLit(lamp);
    if (lit) count++;
    showLamp(button, lit, animate);
    button.setAttribute("aria-pressed", String(lit));
    button.disabled = !active;
    status.textContent = lit ? "Lit" : "Unlit";
  });
  get("control-count").textContent = count + " / " + state.count;
  const bulkAvailable = active && lampChanges.size === 0;
  lightAll.disabled = !bulkAvailable || count === state.count;
  reset.disabled = !bulkAvailable || count === 0;
  get("open-setup").disabled = !bulkAvailable;
}

function updateThumbnails(count) {
  if (thumbnailsCount === count) return;
  thumbnailsCount = count;
  for (const { thumbnail, id } of layoutCards) {
    const dots = positionLamps(count, id, 100, 58).map(({ x, y, size }) => {
      const dot = document.createElement("i");
      dot.style.setProperty("--x", x + "%");
      dot.style.setProperty("--y", y / 58 * 100 + "%");
      dot.style.setProperty("--size", Math.min(15, Math.max(1.4, size * .66)) + "%");
      return dot;
    });
    thumbnail.replaceChildren(...dots);
  }
}

function renderSetup() {
  if (!draft || setupView.hidden) return;
  const valid = Number.isInteger(input.valueAsNumber) && input.validity.valid;
  const changed = draft.count !== state.count || draft.layout !== state.layout;
  const active = connection === "online" && !pending;
  input.setAttribute("aria-invalid", String(!valid));
  get("current-setup").textContent = "Live · " + lampLabel(state.count) + " · " + nameOf(state.layout);
  get("preview-name").textContent = nameOf(draft.layout);
  get("preview-count").textContent = lampLabel(draft.count);
  get("count-down").disabled = draft.count <= MIN_LAMPS || pending;
  get("count-up").disabled = draft.count >= MAX_LAMPS || pending;
  input.disabled = pending;
  apply.disabled = !active || !changed || !valid;
  for (const { button, id } of layoutCards) {
    button.setAttribute("aria-pressed", String(draft.layout === id));
    button.disabled = pending;
  }
  updateThumbnails(draft.count);
  preview({ ...draft, litMask: state.litMask });
}

function receiveState(next, previous) {
  if (previous && next.generation !== previous.generation) feedback.textContent = "";
  state = next;
  renderControls(!!previous && previous.generation === next.generation);
  renderSetup();
}

const sync = connectCeremony(receiveState, (next) => {
  connection = next;
  const badge = get("connection");
  badge.dataset.state = next;
  badge.querySelector("span").textContent = next === "online" ? "Live sync" :
    next === "unauthorized" ? "Sign-in required" : "Reconnecting…";
  if (next === "unauthorized") {
    feedback.textContent = "Reload the controls to sign in again.";
  }
  renderControls();
  renderSetup();
}, 1100);

async function sendUpdate(path, data, status) {
  try {
    const { response, body } = await ceremonyRequest(path, data);
    if (!response.ok) {
      if (body.state) sync.receive(body.state);
      if (response.status >= 500) sync.setConnection("offline");
      else if ([401, 403].includes(response.status)) sync.setConnection("unauthorized");
      status.textContent = body.error ?? "Please try again.";
      return false;
    }
    sync.receive(body);
    return true;
  } catch {
    sync.setConnection("offline");
    status.textContent = "Connection interrupted. Check the current ceremony after reconnecting.";
    return false;
  }
}

async function tapLamp(lamp) {
  if (!state || pending || connection !== "online") return;
  const lit = !displayedLit(lamp);
  const previous = lampChanges.get(lamp);
  feedback.textContent = "";
  if (previous?.generation === state.generation) {
    previous.lit = lit;
    renderControls(true);
    return;
  }
  const change = { lit, generation: state.generation };
  lampChanges.set(lamp, change);
  renderControls(true);
  try {
    let sent;
    do {
      sent = change.lit;
      const changed = await sendUpdate("/api/lamp", { lamp, lit: sent, generation: change.generation }, feedback);
      if (!changed || state.generation !== change.generation || connection !== "online") return;
    } while (sent !== change.lit);
    feedback.textContent = "Lamp " + lamp + (change.lit ? " lit." : " extinguished.");
  } finally {
    if (lampChanges.get(lamp) === change) lampChanges.delete(lamp);
    renderControls();
    void sync.refresh();
  }
}

async function mutate(path, data, message, status) {
  if (pending || lampChanges.size || connection !== "online") return;
  pending = true;
  status.textContent = "";
  renderControls();
  renderSetup();
  try {
    if (await sendUpdate(path, data, status)) status.textContent = message;
  } finally {
    pending = false;
    renderControls();
    renderSetup();
    void sync.refresh();
  }
}

function openConfirmation(title, message, actionLabel, action) {
  get("confirm-title").textContent = title;
  get("confirm-message").textContent = message;
  get("confirm-action").textContent = actionLabel;
  confirmation = action;
  confirmDialog.returnValue = "cancel";
  confirmDialog.showModal();
}

confirmDialog.addEventListener("close", () => {
  if (confirmDialog.returnValue === "confirm") confirmation?.();
  confirmation = null;
});

lightAll.addEventListener("click", () => {
  const { revision, generation } = state;
  void mutate("/api/light-all", { revision, generation }, "All lamps are lit.", feedback);
});

reset.addEventListener("click", () => {
  const { revision, generation } = state;
  openConfirmation("Extinguish all lamps?", "The current count and arrangement will be kept.", "Extinguish lamps",
    () => void mutate("/api/reset", { revision, generation }, "All lamps have been extinguished.", feedback));
});

get("open-setup").addEventListener("click", () => {
  draft = { count: state.count, layout: state.layout };
  guestView.hidden = true;
  setupView.hidden = false;
  input.value = draft.count;
  settingsFeedback.textContent = idlePreview;
  renderSetup();
  window.scrollTo(0, 0);
  get("close-setup").focus({ preventScroll: true });
});
get("close-setup").addEventListener("click", () => {
  if (pending) return;
  setupView.hidden = true;
  guestView.hidden = false;
  get("open-setup").focus({ preventScroll: true });
  window.scrollTo(0, 0);
});

function readCount() {
  if (Number.isInteger(input.valueAsNumber) && input.validity.valid) {
    draft.count = input.valueAsNumber;
    settingsFeedback.textContent = idlePreview;
  } else {
    settingsFeedback.textContent = "Enter a whole number from " + MIN_LAMPS + " to " + MAX_LAMPS + ".";
  }
  renderSetup();
}

input.addEventListener("input", readCount);
for (const [id, step] of [["count-down", -1], ["count-up", 1]]) {
  get(id).addEventListener("click", () => {
    input.value = Math.min(MAX_LAMPS, Math.max(MIN_LAMPS, draft.count + step));
    readCount();
  });
}

apply.addEventListener("click", () => {
  const { count, layout } = draft;
  const { revision, generation } = state;
  const data = { count, layout, revision, generation };
  const save = (removeLit) => void mutate("/api/settings", { ...data, removeLit },
    "Setup applied to the LED display.", settingsFeedback);
  if (state.litMask >= 2 ** count) {
    openConfirmation("Remove lit lamps?", "Reducing the count will extinguish lit lamps above the new total.",
      "Apply new count", () => save(true));
  } else {
    save(false);
  }
});
