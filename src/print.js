import { section } from "./model.js";
import { triangle, H } from "./render.js";
export const formats = [
  ["A4", 297, 210],
  ["US Letter", 279.4, 215.9],
  ["4 × 6 in", 152.4, 101.6],
  ["5 × 7 in", 177.8, 127],
];

export function instructions(n) {
  return [
    [
      "Separate the six pieces",
      "Use the map above to identify each piece. Cut along the white gaps, keeping each group of " +
        n +
        " triangles connected.",
    ],
    [
      "Make three strips",
      "Pair each letter with its primed back (A with A′, B with B′, C with C′). Match the numbered triangles and center dots on the map. Glue the blank sides together, then crease every dashed line both ways.",
    ],
    [
      "Orient each strip",
      "Use the unprimed fronts shown above. Start at triangle 1 and count along the strip. Each fold moves the entire remaining tail.",
    ],
    [
      "Fold each section",
      n === 6
        ? "Fold 2 behind 1, then 4 over 3. Fold the 3–4 pair over 1–2. Fold 6 over 5."
        : n === 4
          ? "Fold 2 over 1 toward you. Then fold 4 over 3 toward you. Leave the two stacks side by side."
          : "Fold 2 over 1 toward you. Leave triangle 3 beside them. Each section now fills a third of a hexagon.",
    ],
    [
      "Tape the hinges",
      "Arrange A, B, C clockwise with the indicated corners at the center and photo 1 up. Tape the end edge of each strip to the start of the next, including C to A. Join only the end leaves.",
    ],
    [
      "Pinch and open",
      "Pinch alternate corners together, then ease the center open. If it resists, try the other corners. Use the 3D view to check the available folds.",
    ],
  ];
}
function label(c, s, x, y, size, bold = false, center = false) {
  c.save();
  c.translate(x, y);
  c.scale(size / 100, size / 100);
  c.fillStyle = "#242421";
  c.textAlign = center ? "center" : "left";
  c.font = (bold ? "bold " : "") + "100px DM, sans-serif";
  c.fillText(s, 0, 0);
  c.restore();
}
// Each entry places one connected strip on the triangular lattice.
// Columns are half edges and rows are triangle heights. Reflect the backs
// before rotating. The same placements drive the on-screen assembly map.
export function packing(n) {
  if (n === 3)
    return {
      width: 3.5,
      height: 3 * H,
      items: [0, 1, 2].flatMap((j) => [
        [j, false, 1, 1, j],
        [j, true, 2, 4, j + 1],
      ]),
    };
  if (n === 4)
    return {
      width: 5 * H,
      height: 3,
      rotate: true,
      items: [
        [0, false, 2, 2, 0],
        [1, false, 2, 2, 2],
        [2, false, 2, 4, 0],
        [0, true, 1, 5, 5],
        [1, true, 2, 1, 5],
        [2, true, 2, 3, 3],
      ],
    };
  return {
    width: 6 * H,
    height: 3.5,
    rotate: true,
    items: [0, 1, 2].flatMap((j) => [
      [j, false, 0, 0, j * 2],
      [j, true, 3, 0, j * 2 + 2],
    ]),
  };
}
// Compact strip placements on the triangular lattice. Each row gives the board
// in half-edges and triangle heights, then [back, rotation in 60° steps, x, y].
// For each capacity these are the tightest boards for our four paper ratios,
// found by enumerating non-overlapping rotations and lattice translations.
const boards = {
  3: [
    [
      4,
      3,
      [
        [0, 0, 0, 1],
        [0, 1, 1, 2],
        [1, 1, 3, 2],
      ],
    ],
    [
      6,
      2,
      [
        [0, 0, 0, 1],
        [0, 0, 2, 1],
        [1, 1, 5, 2],
      ],
    ],
    [
      4,
      2,
      [
        [0, 0, 0, 1],
        [1, 1, 3, 2],
      ],
    ],
    [
      3,
      3,
      [
        [0, 0, 0, 1],
        [1, 1, 2, 3],
      ],
    ],
    [4, 1, [[0, 1, 1, 0]]],
    [3, 2, [[0, 0, 0, 1]]],
  ],
  4: [
    [
      4,
      4,
      [
        [0, 0, 0, 1],
        [0, 4, 3, 4],
        [1, 4, 2, 1],
      ],
    ],
    [
      6,
      3,
      [
        [0, 0, 0, 1],
        [0, 2, 5, 0],
        [1, 3, 1, 2],
      ],
    ],
    [
      5,
      2,
      [
        [0, 2, 2, 0],
        [1, 1, 4, 2],
      ],
    ],
    [3, 2, [[0, 2, 2, 0]]],
  ],
  6: [
    [
      7,
      3,
      [
        [0, 0, 0, 0],
        [0, 0, 0, 1],
        [1, 0, 7, 2],
      ],
    ],
    [
      7,
      2,
      [
        [0, 0, 0, 0],
        [1, 0, 7, 1],
      ],
    ],
    [4, 4, [[0, 1, 1, 0]]],
    [5, 3, [[0, 2, 5, 0]]],
  ],
};
function repeatBoard([cols, rows, slots]) {
  const a = cols / 2,
    b = rows * H,
    rotate = a < b;
  const next = [0, 0];
  return Array.from({ length: 6 / slots.length }, (_, page) => {
    // Reflect alternating boards to balance the three fronts and three backs.
    const items = slots.map(([side, k, x, y]) => {
      if (page % 2) {
        side = 1 - side;
        k = -k;
        x = cols - x;
      }
      return [next[side]++, Boolean(side), k, x, y];
    });
    return { width: Math.max(a, b), height: Math.min(a, b), rotate, items };
  });
}
const stripScale = 0.975;
const plans = new Map();
function layouts(n, format) {
  const key = n + "-" + format;
  if (!plans.has(key)) {
    const [, w, h] = formats[format];
    const options = [[packing(n)], ...boards[n].map(repeatBoard)]
      .map((pages) => {
        const { width, height } = pages[0];
        const max = Math.floor(10 * 2 * stripScale * 0.95 * Math.min(w / width, h / height)) / 10;
        return { pages, max };
      })
      .sort((a, b) => a.pages.length - b.pages.length || b.max - a.max);
    plans.set(
      key,
      options.filter((o, i) => options.slice(0, i).every((prev) => prev.max < o.max)),
    );
  }
  return plans.get(key);
}
export function finishedSize({ n, format, diameter }) {
  const options = layouts(n, format);
  const single = options[0].max,
    max = options.at(-1).max;
  const value = diameter ?? single;
  const plan = options.find((o) => value <= o.max);
  return {
    single,
    max,
    value,
    pages: plan?.pages ?? [],
    fits: Number.isFinite(value) && value >= 0.1 && !!plan,
    scale: value / (2 * stripScale),
  };
}
export function geometry(model, n, board = packing(n)) {
  const { width, height, rotate, items } = board;
  return items.map(([j, back, k, u, v]) => {
    const pieces = section(model.initial, j);
    const angle = (k * Math.PI) / 3,
      cos = Math.cos(angle),
      sin = Math.sin(angle);
    function place([x, y]) {
      if (back) x = -x;
      const a = x * cos - y * sin + u / 2,
        b = x * sin + y * cos + v * H;
      return rotate ? [width - b, a] : [a, b];
    }
    const all = pieces.flatMap((t) => t.pts.map(place));
    const mid = [0, 1].map((d) => all.reduce((total, t) => total + t[d], 0) / all.length);
    // Leave a narrow gutter so identical adjacent photographs remain separable.
    const transform = (point) =>
      place(point).map((value, d) => mid[d] + (value - mid[d]) * stripScale);
    return pieces.map(({ id, sign, pts, order }, i) => ({
      pts: pts.map(transform),
      order,
      pic: model.pictures[id * sign * (back ? -1 : 1)],
      name: "ABC"[j] + (back ? "′" : "") + (i + 1),
      back,
    }));
  });
}
function drawKey(c, strip) {
  strip.forEach(({ order, pts, name, back }, i) => {
    const [o, l, r] = order.map((v) => pts[v]);
    for (const [a, b, crease] of [
      [l, r, false],
      [o, l, i > 0],
      [o, r, i < strip.length - 1],
    ]) {
      if (b === l && i > 0) continue;
      c.beginPath();
      c.moveTo(...a);
      c.lineTo(...b);
      c.setLineDash([]);
      c.lineWidth = 0.022;
      c.strokeStyle = "white";
      c.stroke();
      if (crease) {
        c.setLineDash([0.055, 0.035]);
        c.lineWidth = 0.012;
        c.strokeStyle = "#191919";
        c.stroke();
      }
    }
    c.setLineDash([]);
    const x = (o[0] + l[0] + r[0]) / 3,
      y = (o[1] + l[1] + r[1]) / 3;
    if (i === 0 || i === strip.length - 1) {
      c.beginPath();
      c.arc(pts[0][0] * 0.85 + x * 0.15, pts[0][1] * 0.85 + y * 0.15, 0.038, 0, Math.PI * 2);
      c.fillStyle = "#ff5429";
      c.fill();
      c.strokeStyle = "white";
      c.lineWidth = 0.012;
      c.stroke();
    }
    c.beginPath();
    c.arc(x, y, 0.182, 0, 2 * Math.PI);
    c.fillStyle = back ? "#ffe5cf" : "white";
    c.fill();
    label(c, name, x, y + 0.05, 0.145, true, true);
  });
}
export function sheet(project, model, dpi = 300, guide = false, page = 0) {
  const { faces, n, format } = project,
    [, w, h] = formats[format],
    canvas = document.createElement("canvas");
  canvas.width = Math.round((w * dpi) / 25.4);
  canvas.height = Math.round((h * dpi) / 25.4);
  const c = canvas.getContext("2d");
  c.fillStyle = "white";
  c.fillRect(0, 0, canvas.width, canvas.height);
  const size = finishedSize(project);
  const board = size.pages[page] ?? packing(n);
  const { width, height } = board;
  if (!guide && !size.fits) throw new RangeError("Diameter does not fit the selected paper");
  const scale = guide
    ? 0.95 * Math.min(canvas.width / width, canvas.height / height)
    : (size.scale * dpi) / 25.4;
  c.translate((canvas.width - width * scale) / 2, (canvas.height - height * scale) / 2);
  c.scale(scale, scale);
  const strips = geometry(model, n, board);
  for (const strip of strips) for (const { pts, pic } of strip) triangle(c, pts, pic, faces);
  if (guide) for (const strip of strips) drawKey(c, strip);
  return canvas;
}
