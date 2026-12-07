import { positionLamps } from "./arrangements.js";
import { isLit } from "./sync.js";

const art = document.createElement("template");
art.innerHTML = `
  <div class="lamp-art" aria-hidden="true">
    <span class="lamp-shadow"></span>
    <span class="lamp-aura"></span>
    <span class="lamp-flame"><i></i><b></b></span>
    <span class="lamp-sparks"><i></i><i></i><i></i></span>
    <img src="/images/brass-lamp.webp" alt="" width="870" height="479" draggable="false">
  </div>`;

export function lampArt() {
  return art.content.cloneNode(true);
}

export function showLamp(element, lit, animate) {
  const changed = element.classList.contains("is-lit") !== lit;
  element.classList.toggle("is-lit", lit);
  if (!lit) element.classList.remove("just-lit");
  if (lit && changed && animate) {
    element.classList.add("just-lit");
    setTimeout(() => element.classList.remove("just-lit"), 1400);
  }
}

export function lampField(field, accessible = false) {
  let lamps = [];
  let arrangement;
  let drawSize;

  function draw() {
    const width = field.clientWidth;
    const height = field.clientHeight;
    if (!arrangement?.count || !width || !height) return;
    if (drawSize?.width === width && drawSize.height === height &&
        drawSize.count === arrangement.count && drawSize.layout === arrangement.layout) return;
    const { count, layout } = arrangement;
    const positions = positionLamps(count, layout, width, height);
    lamps.forEach((element, i) => {
      const { x, y, size } = positions[i];
      element.style.setProperty("--x", x + "px");
      element.style.setProperty("--y", y + "px");
      element.style.setProperty("--size", size + "px");
    });
    drawSize = { width, height, count, layout };
  }

  new ResizeObserver(draw).observe(field);
  return (state, animate = false) => {
    arrangement = state;
    if (state.count !== lamps.length) {
      drawSize = undefined;
      for (const element of lamps.splice(state.count)) element.remove();
      while (lamps.length < state.count) {
        const element = document.createElement("div");
        element.className = "stage-lamp";
        if (accessible) element.setAttribute("role", "listitem");
        element.append(lampArt());
        field.append(element);
        lamps.push(element);
      }
    }
    draw();
    lamps.forEach((element, i) => {
      const lit = isLit(i + 1, state);
      showLamp(element, lit, animate);
      if (accessible) element.setAttribute("aria-label", "Lamp " + (i + 1) + (lit ? ", lit" : ", unlit"));
    });
  };
}
