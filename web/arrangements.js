export const MIN_LAMPS = 1;
export const MAX_LAMPS = 48;
export const DEFAULT_SETTINGS = { count: 8, layout: "balanced" };

const point = (x, y) => ({ x, y });

function rows(lengths, stagger = false) {
  return lengths.flatMap((length, row) =>
    Array.from({ length }, (_, column) => point(
      column - (length - 1) / 2 + (stagger ? (row % 2 ? .25 : -.25) : 0), row * .82,
    )),
  );
}

function grid(count, width, stagger = false) {
  const height = Math.ceil(count / width);
  const extra = count % height;
  return rows(Array.from({ length: height }, (_, row) =>
    Math.floor(count / height) + (row < extra ? 1 : 0),
  ), stagger);
}

function shapedRows(count, weight) {
  const height = Math.min(count, Math.ceil(Math.sqrt(count)));
  const weights = Array.from({ length: height }, (_, i) => weight(i / (height - 1)));
  const totalWeight = weights.reduce((sum, value) => sum + value, 0);
  const shares = weights.map((value) => 1 + (count - height) * value / totalWeight);
  const lengths = shares.map(Math.floor);
  const unassigned = count - lengths.reduce((sum, value) => sum + value, 0);
  const priority = shares.map((share, i) => ({ i, fraction: share - lengths[i] }));
  priority.sort((a, b) => b.fraction - a.fraction);
  for (const { i } of priority.slice(0, unassigned)) lengths[i]++;
  return rows(lengths);
}

function ellipse(count, rx, ry, start = -Math.PI / 2, sweep = 2 * Math.PI, offset = 0) {
  const divisions = Math.min(Math.abs(sweep), 2 * Math.PI) === 2 * Math.PI ? count : count - 1;
  return Array.from({ length: count }, (_, i) => {
    const angle = start + sweep * (divisions ? i / divisions : .5);
    return point(offset + rx * Math.cos(angle), ry * Math.sin(angle));
  });
}

function line(count, getY) {
  return Array.from({ length: count }, (_, index) => {
    const x = index / (count - 1) * 2 - 1;
    return point(x, getY(x, index));
  });
}

export const ARRANGEMENTS = [
  { id: "balanced", name: "Balanced rows", points: (n) => grid(n, Math.ceil(Math.sqrt(n * 1.9))) },
  { id: "circle", name: "Circle", points: (n) => ellipse(n, 1, 1) },
  { id: "pyramid", name: "Pyramid", points: (n) => shapedRows(n, (y) => y) },
  { id: "arch", name: "Arch", points: (n) => ellipse(n, 1, .54, Math.PI, Math.PI) },
  { id: "row", name: "Single row", points: (n) => rows([n]) },
  { id: "staggered", name: "Staggered rows", points: (n) => grid(n, Math.ceil(Math.sqrt(n * 2.2)), true) },
  { id: "compact", name: "Compact grid", points: (n) => grid(n, Math.ceil(Math.sqrt(n))) },
  { id: "oval", name: "Oval", points: (n) => ellipse(n, 1.35, .72) },
  { id: "diamond", name: "Diamond", points: (n) => shapedRows(n, (y) => 1 - .9 * Math.abs(2 * y - 1)) },
  { id: "crescent", name: "Crescent", points: (n) => ellipse(n, 1.2, .7, Math.PI * 1.19, -Math.PI * 1.38) },
  { id: "double-ring", name: "Double ring", points: (n) => {
    if (n < 5) return ellipse(n, 1, .82);
    const inner = Math.round(n / 3);
    return [...ellipse(n - inner, 1, .82), ...ellipse(inner, .48, .39, 0)];
  } },
  { id: "inverted", name: "Inverted pyramid", points: (n) => shapedRows(n, (y) => 1 - y) },
  { id: "twin-rings", name: "Twin circles", points: (n) => [
    ...ellipse(Math.ceil(n / 2), .58, .58, -Math.PI / 2, 2 * Math.PI, -.77),
    ...ellipse(Math.floor(n / 2), .58, .58, -Math.PI / 2, 2 * Math.PI, .77),
  ] },
  { id: "wave", name: "Wave", points: (n) => line(n, (x) => .30 * Math.sin(x * 1.65 * Math.PI)) },
  { id: "chevron", name: "Chevron", points: (n) => line(n, (x) => .66 * (1 - Math.abs(x))) },
  { id: "spiral", name: "Spiral", points: (n) => Array.from({ length: n }, (_, index) => {
    const distance = Math.sqrt(index / (n - 1));
    const angle = distance * Math.min(Math.sqrt(n) * Math.PI, 5 * Math.PI);
    return point(distance * Math.cos(angle), distance * Math.sin(angle));
  }) },
  { id: "cross", name: "Cross", points: (n) => Array.from({ length: n }, (_, index) => {
    if (!index) return point(0, 0);
    const direction = (index - 1) % 4 * Math.PI / 2;
    const distance = Math.ceil(index / 4);
    return point(distance * Math.cos(direction), .82 * distance * Math.sin(direction));
  }) },
  { id: "zigzag", name: "Zigzag", points: (n) => line(n, (_, i) => (i % 2 ? 1 : -1) * Math.min(.25, 2 / n)) },
  { id: "column", name: "Single column", points: (n) => rows(Array(n).fill(1)) },
  { id: "semicircle", name: "Semicircle", points: (n) => ellipse(n, 1, .71, Math.PI, -Math.PI) },
];

export function positionLamps(count, layout, width, height) {
  const arrangement = ARRANGEMENTS.find(({ id }) => id === layout) ?? ARRANGEMENTS[0];
  const points = count === 1 ? [point(0, 0)] : arrangement.points(count);
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const left = Math.min(...xs), right = Math.max(...xs);
  const top = Math.min(...ys), bottom = Math.max(...ys);
  let spacing = count === 1 ? 1 : Infinity;
  for (let i = 0; i < count; i++) {
    for (let j = i + 1; j < count; j++) {
      spacing = Math.min(spacing, Math.hypot(xs[i] - xs[j], (ys[i] - ys[j]) / .88));
    }
  }
  const scale = Math.min(width * .89 / (right - left + 1.2 * spacing),
    height * .87 / (bottom - top + .95 * spacing));
  const size = Math.min(scale * spacing * .82, width * .34, height * .53);
  return points.map(({ x, y }) => ({
    x: width / 2 + (x - (left + right) / 2) * scale,
    y: height / 2 + (y - (top + bottom) / 2) * scale,
    size,
  }));
}
