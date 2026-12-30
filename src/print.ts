import type { Face, Point, Variant, PrintStyle } from "./domain.ts";
import { tapeLimit, tapePages, type TapePage } from "./taping.ts";
import type { Model } from "./model.ts";
type Format = [label: string, width: number, height: number, group: string, note?: string];
type Size = { n: Variant; format: number; diameter?: number | null; printStyle: PrintStyle };
type Slot = [strip: number, back: boolean, turns: number, x: number, y: number];
type StripBoard = { width: number; height: number; rotate?: boolean; items: Slot[] };
type Template = [number, number, [number, number, number, number][]];
type Board = StripBoard | TapePage;
type Piece = ReturnType<typeof stripGeometry>[number][number];
import { section } from "./model.ts";
import { triangle, H } from "./render.ts";
const din = "DIN paper",
  us = "North American paper",
  inch = "Photo prints · inches",
  metric = "Photo prints · cm",
  dm = "dm Germany · Foto";
const instant = "Sofortfoto",
  lab = "Lab print",
  both = "Sofortfoto or lab print";
export const formats: Format[] = [
  ["A4", 297, 210, din],
  ["US Letter", 279.4, 215.9, us],
  ["4 × 6 in", 152.4, 101.6, inch],
  ["5 × 7 in", 177.8, 127, inch],
  // Nominal image area in mm. dm adds the outer border at the station.
  ...(
    [
      [5, 15, instant],
      [9, 13, both],
      [10, 10, "Sofortfoto · white border on 15 × 15 cm paper"],
      [10, 15, both],
      [11, 17, lab],
      [13, 18, "Lab print or Sofortfoto with a white border on 15 × 20 cm paper"],
      [15, 15, instant],
      [15, 20, instant],
      [20, 20, instant],
      [20, 30, instant],
    ] as const
  ).map<Format>(([h, w, note]) => [`${h} × ${w} cm`, w * 10, h * 10, dm, note]),
  ["A3", 420, 297, din],
  ["A5", 210, 148, din],
  ["A6", 148, 105, din],
  ["Half Letter", 215.9, 139.7, us],
  ["US Legal", 355.6, 215.9, us],
  ["Tabloid", 431.8, 279.4, us],
  ...(
    [
      [3.5, 5],
      [4, 4],
      [4, 5],
      [4, 5.3],
      [5, 5],
      [6, 6],
      [6, 8],
      [6, 9],
      [8, 8],
      [8, 10],
      [8, 12],
      [10, 10],
      [10, 12],
      [11, 14],
      [12, 12],
    ] as const
  ).map<Format>(([h, w]) => [`${h} × ${w} in`, w * 25.4, h * 25.4, inch]),
  ...(
    [
      [9, 12],
      [10, 13],
      [10, 14],
      [11, 15],
      [12, 18],
      [13, 19],
      [15, 21],
      [15, 23],
      [18, 24],
      [20, 25],
      [21, 30],
      [24, 30],
      [25, 38],
      [30, 30],
      [30, 40],
    ] as const
  ).map<Format>(([h, w]) => [`${h} × ${w} cm`, w * 10, h * 10, metric]),
];
export const formatGroups = [dm, metric, inch, din, us].map((label) => ({
  label,
  ids: formats
    .flatMap((f, i) => (f[3] === label ? [i] : []))
    .sort((a, b) => formats[a][2] - formats[b][2] || formats[a][1] - formats[b][1]),
}));
export function instructions(n: Variant, style: PrintStyle) {
  const prep =
    style === "taping"
      ? [
          [
            "Mark and cut the triangles",
            "Match each print to its map. In pencil, copy each ID and the marked corner onto the blank back. Align a ruler with each pair of outside ticks. Cut across the whole row, keeping the sheet in place until all cuts are complete.",
          ],
          [
            "Make three hinged strips",
            "Glue each front to the matching back (A1 to A′1 and so on), lining up the marked corners. Follow the strip map with fronts up. Tape each shared edge separately, leaving a hairline gap. Flex each hinge both ways.",
          ],
        ]
      : [
          [
            "Separate the six pieces",
            "Match the small IDs beside the triangles to the map before trimming them off. Cut along the white gaps, keeping each group of " +
              n +
              " triangles connected.",
          ],
          [
            "Make three strips",
            "Pair each letter with its primed back (A with A′, B with B′, C with C′). Match the numbered triangles and center dots on the map. Glue the blank sides together, then crease every solid fold line both ways.",
          ],
        ];
  return [
    ...prep,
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
function label(
  c: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  size: number,
  bold = false,
  center = false,
) {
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
export function packing(n: Variant): StripBoard {
  if (n === 3)
    return {
      width: 3.5,
      height: 3 * H,
      items: [0, 1, 2].flatMap<Slot>((j) => [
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
    items: [0, 1, 2].flatMap<Slot>((j) => [
      [j, false, 0, 0, j * 2],
      [j, true, 3, 0, j * 2 + 2],
    ]),
  };
}
// Compact strip placements on the triangular lattice. Each row gives the board
// in half-edges and triangle heights, then [back, rotation in 60° steps, x, y].
// For each capacity these are the tightest boards for the supported paper ratios,
// found by enumerating non-overlapping rotations and lattice translations.
const boards: Record<Variant, Template[]> = {
  3: [
    [4, 1, [[0, 1, 1, 0]]],
    [3, 2, [[0, 0, 0, 1]]],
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
    [
      7,
      1,
      [
        [0, 1, 1, 0],
        [1, 2, 4, 1],
      ],
    ],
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
      3,
      5,
      [
        [0, 0, 0, 1],
        [0, 0, 0, 3],
        [1, 1, 2, 5],
      ],
    ],
    [
      10,
      2,
      [
        [0, 0, 0, 1],
        [0, 0, 6, 1],
        [0, 1, 4, 1],
        [1, 1, 3, 2],
        [1, 1, 9, 2],
        [1, 2, 4, 1],
      ],
    ],
    [
      6,
      4,
      [
        [0, 0, 0, 1],
        [0, 0, 0, 3],
        [0, 0, 2, 1],
        [1, 0, 6, 3],
        [1, 1, 3, 4],
        [1, 1, 5, 2],
      ],
    ],
  ],
  4: [
    [3, 2, [[0, 2, 2, 0]]],
    [
      5,
      2,
      [
        [0, 2, 2, 0],
        [1, 1, 4, 2],
      ],
    ],
    [
      3,
      4,
      [
        [0, 2, 2, 0],
        [1, 1, 2, 4],
      ],
    ],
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
      7,
      2,
      [
        [0, 2, 2, 0],
        [0, 2, 4, 0],
        [1, 1, 6, 2],
      ],
    ],
    [
      13,
      2,
      [
        [0, 2, 2, 0],
        [0, 2, 4, 0],
        [0, 2, 6, 0],
        [1, 1, 8, 2],
        [1, 1, 10, 2],
        [1, 1, 12, 2],
      ],
    ],
    [
      7,
      4,
      [
        [0, 2, 2, 0],
        [0, 2, 2, 2],
        [0, 2, 4, 0],
        [1, 1, 4, 4],
        [1, 1, 6, 2],
        [1, 1, 6, 4],
      ],
    ],
  ],
  6: [
    [4, 4, [[0, 1, 1, 0]]],
    [5, 3, [[0, 2, 5, 0]]],
    [7, 1, [[0, 0, 0, 0]]],
    [
      7,
      2,
      [
        [0, 0, 0, 0],
        [1, 0, 7, 1],
      ],
    ],
    [
      6,
      4,
      [
        [0, 1, 1, 0],
        [1, 1, 6, 3],
      ],
    ],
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
      13,
      2,
      [
        [0, 0, 0, 0],
        [0, 0, 6, 0],
        [1, 0, 7, 1],
      ],
    ],
    [
      14,
      3,
      [
        [0, 0, 0, 0],
        [0, 0, 0, 1],
        [0, 0, 0, 2],
        [1, 0, 14, 0],
        [1, 0, 14, 1],
        [1, 0, 14, 2],
      ],
    ],
    [
      10,
      5,
      [
        [0, 0, 0, 0],
        [0, 0, 0, 1],
        [0, 0, 0, 3],
        [1, 0, 7, 2],
        [1, 0, 7, 4],
        [1, 2, 7, 4],
      ],
    ],
  ],
};
function repeatBoard([cols, rows, slots]: Template): StripBoard[] {
  const a = cols / 2,
    b = rows * H,
    rotate = a < b;
  const next = [0, 0];
  return Array.from({ length: 6 / slots.length }, (_, page) => {
    // Reflect alternating boards to balance the three fronts and three backs.
    const items = slots.map<Slot>(([side, k, x, y]) => {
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
// Spread strip centers into part of the outer margin, preserving the
// usable diameter and page count while making room for the printed IDs.
const stripScale = 0.95;
const usableFraction = 0.95 * 0.975;
const plans = new Map<string, { pages: StripBoard[]; max: number }[]>();
function layouts(n: Variant, format: number) {
  const key = n + "-" + format;
  if (!plans.has(key)) {
    const [, w, h] = formats[format];
    const options = [[packing(n)], ...boards[n].map(repeatBoard)]
      .map((pages) => {
        const { width, height } = pages[0];
        const max = Math.floor(10 * 2 * usableFraction * Math.min(w / width, h / height)) / 10;
        return { pages, max };
      })
      .sort(
        (a, b) =>
          a.pages.length - b.pages.length ||
          a.pages[0].width * a.pages[0].height - b.pages[0].width * b.pages[0].height ||
          b.max - a.max,
      );
    plans.set(
      key,
      options.filter((o, i) => options.slice(0, i).every((prev) => prev.max < o.max)),
    );
  }
  return plans.get(key)!;
}
export const defaultDiameter = 200;
export const defaultFormat = formats.findIndex(
  ([, width, height, group]) => group === dm && width === 300 && height === 200,
);
export function finishedSize({ n, format, diameter, printStyle }: Size) {
  const value = diameter ?? defaultDiameter;
  if (printStyle === "taping") {
    const [, w, h] = formats[format];
    const max = tapeLimit(w, h);
    const pages = value >= 0.1 && value <= max ? tapePages(6 * n, w, h, value / 2) : [];
    return { max, value, pages, fits: pages.length > 0, scale: value / 2 };
  }
  const options = layouts(n, format);
  const max = options.at(-1)!.max;
  const plan = options.find((o) => value <= o.max);
  return {
    max,
    value,
    pages: plan?.pages ?? [],
    fits: Number.isFinite(value) && value >= 0.1 && !!plan,
    scale: value / (2 * stripScale),
  };
}
function stripGeometry(model: Model, board: StripBoard) {
  const { width, rotate, items } = board;
  return items.map(([j, back, k, u, v]) => {
    const pieces = section(model.initial, j);
    const angle = (k * Math.PI) / 3,
      cos = Math.cos(angle),
      sin = Math.sin(angle);
    function place([x, y]: Point): Point {
      if (back) x = -x;
      const a = x * cos - y * sin + u / 2,
        b = x * sin + y * cos + v * H;
      return rotate ? [width - b, a] : [a, b];
    }
    const all = pieces.flatMap((t) => t.pts.map(place));
    const mid = [0, 1].map((d) => all.reduce((total, t) => total + t[d], 0) / all.length);
    // Leave a narrow gutter so identical adjacent photographs remain separable.
    const transform = (point: Point): Point => {
      const [x, y] = place(point);
      return [mid[0] + (x - mid[0]) * stripScale, mid[1] + (y - mid[1]) * stripScale];
    };
    return pieces.map(({ id, sign, pts, order }, i) => ({
      pts: pts.map(transform),
      order,
      pic: model.pictures[id * sign * (back ? -1 : 1)],
      name: "ABC"[j] + (back ? "′" : "") + (i + 1),
      back,
    }));
  });
}
function winding([[x, y], [a, b], [u, v]]: Point[]) {
  return Math.sign((a - x) * (v - y) - (b - y) * (u - x));
}
export function geometry(model: Model, n: Variant, board: Board = packing(n)): Piece[][] {
  if ("items" in board) return stripGeometry(model, board);
  const source = stripGeometry(model, packing(n)).flat();
  return board.triangles.map((cell, i) => {
    const t = source[board.offset + i];
    // Preserve corner 0 and the winding, including the mirrored backs.
    const [a, b, c] = cell;
    return [{ ...t, pts: winding(cell) === winding(t.pts) ? cell : [a, c, b] }];
  });
}
// The edge opposite the apex is always a cut edge. Stagger facing labels
// along that edge so two adjacent strips can share the same narrow gutter.
export function printId({ pts, order }: Piece, scale: number, board: Board, w: number, h: number) {
  const [o, l, r] = order.map((i) => pts[i]);
  const mx = (l[0] + r[0]) / 2,
    my = (l[1] + r[1]) / 2;
  const nx = (mx - o[0]) / (stripScale * H),
    ny = (my - o[1]) / (stripScale * H);
  // Reserve the half millimeter clipped by browser print sections and
  // a little extra for raster rounding, even on very narrow photo stock.
  const clearance = Math.min(
    (w / 2 - 0.65) / scale - Math.abs(mx - board.width / 2),
    (h / 2 - 0.65) / scale - Math.abs(my - board.height / 2),
  );
  const height = Math.min(0.025, 1.8 / scale, clearance / 1.18);
  const width = height * 3.4;
  const point = (along: number, away: number): Point => [
    mx + ny * (along + 0.125) + nx * away,
    my - nx * (along + 0.125) + ny * away,
  ];
  const gap = height * 0.18;
  return {
    bounds: [
      point(-width / 2, gap),
      point(width / 2, gap),
      point(width / 2, gap + height),
      point(-width / 2, gap + height),
    ],
    width,
    height,
    angle: Math.atan2(-nx, ny),
  };
}

function drawId(
  c: CanvasRenderingContext2D,
  t: Piece,
  scale: number,
  board: Board,
  w: number,
  h: number,
) {
  const { bounds, width, height, angle } = printId(t, scale, board, w, h);
  c.save();
  c.translate(...bounds[0]);
  c.rotate(angle);
  c.fillStyle = "#333";
  c.font = "bold 100px sans-serif";
  const m = c.measureText(t.name);
  const ink = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  const sx = Math.min(width / m.width, height / ink);
  c.scale(sx, height / ink);
  c.textAlign = "center";
  c.fillText(t.name, width / (2 * sx), m.actualBoundingBoxAscent);
  c.restore();
}
function drawKey(c: CanvasRenderingContext2D, strip: Piece[], loose: boolean) {
  strip.forEach(({ order, pts, name, back }, i) => {
    const [o, l, r] = order.map((v) => pts[v]);
    for (const [a, b, crease] of [
      [l, r, false],
      [o, l, i > 0],
      [o, r, i < strip.length - 1],
    ] as const) {
      if (b === l && i > 0) continue;
      c.beginPath();
      c.moveTo(...a);
      c.lineTo(...b);
      c.setLineDash([]);
      c.lineWidth = 0.022;
      c.strokeStyle = "white";
      c.stroke();
      if (crease) {
        c.lineWidth = 0.012;
        c.strokeStyle = "#191919";
        c.stroke();
      }
    }
    c.setLineDash([]);
    const x = (o[0] + l[0] + r[0]) / 3,
      y = (o[1] + l[1] + r[1]) / 3;
    if (loose || i === 0 || i === strip.length - 1) {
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
function drawFinish(
  c: CanvasRenderingContext2D,
  board: Board,
  strips: Piece[][],
  scale: number,
  w: number,
  h: number,
) {
  c.strokeStyle = "#333";
  c.beginPath();
  if ("cuts" in board) {
    c.lineWidth = 0.25 / scale;
    for (const [[x, y], [u, v]] of board.cuts) {
      const length = Math.hypot(u - x, v - y) * scale;
      const dx = (u - x) / length,
        dy = (v - y) / length;
      for (const [a, b, s] of [
        [x, y, -1],
        [u, v, 1],
      ]) {
        c.moveTo(a + s * dx * 0.8, b + s * dy * 0.8);
        c.lineTo(a + s * dx * 4, b + s * dy * 4);
      }
    }
  } else {
    c.lineWidth = 0.13 / scale;
    for (const strip of strips) {
      for (const { pts, order } of strip.slice(1)) {
        c.moveTo(...pts[order[0]]);
        c.lineTo(...pts[order[1]]);
      }
      for (const t of strip) drawId(c, t, scale, board, w, h);
    }
  }
  c.stroke();
}
export function sheet(
  project: Size & { faces: Face[] },
  model: Model,
  dpi = 300,
  guide: boolean | "strips" = false,
  page = 0,
) {
  const { faces, n, format } = project,
    [, w, h] = formats[format],
    canvas = document.createElement("canvas");
  canvas.width = Math.round((w * dpi) / 25.4);
  canvas.height = Math.round((h * dpi) / 25.4);
  const c = canvas.getContext("2d")!;
  c.fillStyle = "white";
  c.fillRect(0, 0, canvas.width, canvas.height);
  const size = finishedSize(project);
  const board = guide === "strips" ? packing(n) : (size.pages[page] ?? packing(n));
  const { width, height } = board;
  if (!guide && !size.fits) throw new RangeError("Diameter does not fit the selected paper");
  const scale = guide
    ? 0.95 * Math.min(canvas.width / width, canvas.height / height)
    : (size.scale * dpi) / 25.4;
  c.translate((canvas.width - width * scale) / 2, (canvas.height - height * scale) / 2);
  c.scale(scale, scale);
  const strips = geometry(model, n, board);
  const previewScale = dpi < 200 ? scale : 0;
  for (const strip of strips)
    for (const { pts, pic } of strip) triangle(c, pts, pic, faces, previewScale, 0.7 / scale);
  if (guide) for (const strip of strips) drawKey(c, strip, project.printStyle === "taping");
  else drawFinish(c, board, strips, size.scale, w, h);
  return canvas;
}
