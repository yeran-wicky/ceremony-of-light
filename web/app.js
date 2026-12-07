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
const light = get("light-selected");
const apply = get("apply-setup");
const reset = get("open-reset");
const preview = lampField(get("preview-lamps"));
const tiles = [];
const layoutCards = [];
let selected = 0;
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
    button.disabled = true;
    button.append(lampArt());
    const label = document.createElement("span");
    label.className = "lamp-number";
    label.textContent = "Lamp " + lamp;
    const status = document.createElement("span");
    status.className = "lamp-state";
    button.append(label, status);
    button.addEventListener("click", () => {
      selected = selected === lamp ? 0 : lamp;
      feedback.textContent = "";
      renderControls();
    });
    get("control-lamps").append(button);
    tiles.push({ button, status });
  }
}

function renderControls(animate = false) {
  if (!state) return;
  configureTiles(state.count);
  const active = connection === "online" && !pending;
  let count = 0;
  tiles.forEach(({ button, status }, index) => {
    const lamp = index + 1;
    const lit = isLit(lamp, state);
    const chosen = lamp === selected;
    if (lit) count++;
    showLamp(button, lit, animate);
    button.setAttribute("aria-pressed", String(chosen));
    button.disabled = lit || !active;
    status.textContent = lit ? "Lit" : chosen ? "Selected" : "Unlit";
  });
  get("control-count").textContent = count + " / " + state.count;
  light.disabled = !selected || !active;
  light.querySelector("span").textContent = pending ? "Please wait…" : count === state.count ? "All lamps lit"
    : selected ? "Light lamp " + selected : "Choose a lamp";
  reset.disabled = !count || !active;
  get("open-setup").disabled = !active;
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
  if (previous && next.generation !== previous.generation) {
    selected = 0;
    feedback.textContent = "";
  }
  state = next;
  if (selected && (selected > state.count || isLit(selected, state))) selected = 0;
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

async function mutate(path, data, message, status, focusNext = false) {
  if (pending || connection !== "online") return;
  pending = true;
  status.textContent = "";
  renderControls();
  renderSetup();
  let completed = false;
  try {
    const { response, body } = await ceremonyRequest(path, data);
    if (!response.ok) {
      if (body.state) sync.receive(body.state);
      if (response.status >= 500) sync.setConnection("offline");
      status.textContent = body.error ?? "Please try again.";
      return;
    }
    sync.receive(body);
    status.textContent = message;
    completed = true;
  } catch {
    sync.setConnection("offline");
    status.textContent = "Connection interrupted. Check the current ceremony after reconnecting.";
  } finally {
    pending = false;
    renderControls();
    renderSetup();
    if (completed && focusNext) tiles.find(({ button }) => !button.disabled)?.button.focus({ preventScroll: true });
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

light.addEventListener("click", () => {
  if (!selected || isLit(selected, state)) return;
  void mutate("/api/light", { lamp: selected, generation: state.generation },
    "Lamp " + selected + " lit on the display.", feedback, true);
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
