import { lampField } from "./lamps.js";
import { connectCeremony } from "./sync.js";

const stage = document.getElementById("led-stage");
const fullscreen = document.getElementById("fullscreen");
const status = document.getElementById("led-status");
const drawLamps = lampField(document.getElementById("led-lamps"), true);
let indicatorTimer;
let wakeLock;
let wakeRequest;

let showedCeremony = false;
connectCeremony((next, previous) => {
  showedCeremony = true;
  drawLamps(next, !!previous);
}, (connection) => {
  if (connection === "unauthorized") {
    drawLamps({ count: 0 });
    status.textContent = "Display disconnected. Press P to pair again.";
    if (!showedCeremony) location.replace("/pair");
    return;
  }
  status.textContent = connection === "online" ? "Display connected." : "Display reconnecting.";
}, 650, "/api/display/state");

function revealFullscreen() {
  stage.classList.add("reveal-fullscreen");
  clearTimeout(indicatorTimer);
  indicatorTimer = setTimeout(() => stage.classList.remove("reveal-fullscreen"), 1800);
}

async function stayAwake() {
  if (!navigator.wakeLock || document.hidden || wakeRequest || (wakeLock && !wakeLock.released)) return;
  try {
    wakeRequest = navigator.wakeLock.request("screen");
    wakeLock = await wakeRequest;
  } catch {
    // Browser display settings can keep the screen awake independently.
  } finally {
    wakeRequest = null;
  }
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (stage.requestFullscreen) await stage.requestFullscreen();
    else throw new Error("Fullscreen is unavailable.");
  } catch {
    status.textContent = "The stage already fills the page. Use your browser’s fullscreen control to hide its toolbar.";
  }
  void stayAwake();
}

fullscreen.addEventListener("click", toggleFullscreen);
stage.addEventListener("pointermove", revealFullscreen);
stage.addEventListener("pointerdown", revealFullscreen);
document.addEventListener("fullscreenchange", () => {
  fullscreen.setAttribute("aria-label", document.fullscreenElement ? "Exit fullscreen" : "Enter fullscreen");
  fullscreen.blur();
  stage.classList.remove("reveal-fullscreen");
});
document.addEventListener("keydown", (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
  const key = event.key.toLowerCase();
  if (key === "f") void toggleFullscreen();
  if (key === "p") location.assign("/pair");
});
document.addEventListener("visibilitychange", stayAwake);
void stayAwake();
