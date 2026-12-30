import { faceLetter } from "./domain.ts";
import type { Face, Point, Variant, PrintStyle } from "./domain.ts";
import { tapeLimit, tapePages, type TapePage } from "./taping.ts";
import type { Picture, Model } from "./model.ts";
type Format = [label: string, width: number, height: number, group: string, note?: string];
type Size = { n: Variant; format: number; diameter?: number | null; printStyle: PrintStyle };
type Slot = [strip: number, back: boolean, turns: number, x: number, y: number];
type Flap = { pts: Point[]; name: string };
type StripBoard = { flap?: Flap; width: number; height: number; rotate?: boolean; items: Slot[] };
type Template = [number, number, [number, number, number, number][]];
type ChainBoard = {
  flap?: Flap;
  width: number;
  height: number;
  runs: { shape: ReturnType<typeof horizontal>; offset: number; reverse: boolean; y: number }[];
};
type Board = StripBoard | ChainBoard | TapePage;
type Piece = ReturnType<typeof stripGeometry>[number][number];
import { flatStrip, horizontal } from "./strip.ts";
import { design, start, section } from "./model.ts";
import { triangle, H, tileFor } from "./render.ts";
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
// usable diameter and leaving white gutters for cutting out whole strips.
const stripScale = 0.95;
const usableFraction = 0.95 * 0.975;
// Keep original hinges whenever that costs no additional photo prints.
// Same-length mirrored runs have identical cuts on both sides.
function connectedPlans(n: Variant) {
  const flat = flatStrip(n, start(n));
  return [3 * n, 2 * n].flatMap((split) => {
    const runs = [0, split]
      .filter((offset) => offset < flat.length)
      .map((offset) => ({ offset, shape: horizontal(flat.slice(offset, offset + split)) }));
    function board(sides: boolean[]): ChainBoard {
      let height = 0;
      const rows = sides.flatMap((reverse) =>
        runs.map((run) => {
          const y = height;
          height += run.shape.height;
          return { ...run, y, reverse };
        }),
      );
      return { width: Math.max(...runs.map((r) => r.shape.width)), height, runs: rows };
    }
    return [[board([false, true])], [board([false]), board([true])]];
  });
}
export function runCount(pages: Board[]) {
  return (
    pages.reduce(
      (count, page) =>
        count +
        ("runs" in page
          ? page.runs.length
          : "items" in page
            ? page.items.length
            : page.triangles.length),
      0,
    ) / 2
  );
}
function disjoint(a: Point[], b: Point[]) {
  return [a, b].some((poly) =>
    poly.some(([x, y], i) => {
      const [u, v] = poly[(i + 1) % poly.length];
      const project = ([p, q]: Point) => (p - x) * (v - y) - (q - y) * (u - x);
      const s = a.map(project),
        t = b.map(project);
      return Math.max(...s) < Math.min(...t) - 0.005 || Math.max(...t) < Math.min(...s) - 0.005;
    }),
  );
}
export function paperBounds(board: Board, flap = "flap" in board ? board.flap : undefined) {
  const xs = flap?.pts.map((p) => p[0]) ?? [],
    ys = flap?.pts.map((p) => p[1]) ?? [];
  const left = Math.min(0, ...xs),
    top = Math.min(0, ...ys);
  return {
    left,
    top,
    width: Math.max(board.width, ...xs) - left,
    height: Math.max(board.height, ...ys) - top,
  };
}
function addFlap(pages: (StripBoard | ChainBoard)[], n: Variant, w: number, h: number) {
  let best = 0;
  let selected: { board: StripBoard | ChainBoard; flap: Flap } | undefined;
  const model = design(n);
  for (const board of pages) {
    const pieces = geometry(model, n, board).flat();
    for (const t of pieces) {
      const id = t.name.replace("′", "");
      if (id !== "A1" && id !== "C" + n) continue;
      const [a, b, c] = t.pts;
      const [u, v] = id === "A1" ? [b, c] : [c, b];
      const at = (d: number, h: number): Point => [
        a[0] + d * (u[0] - a[0]) + h * ((a[0] + u[0]) / 2 - v[0]),
        a[1] + d * (u[1] - a[1]) + h * ((a[1] + u[1]) / 2 - v[1]),
      ];
      const pts = [at(0.08, 0), at(0.22, 0.16), at(0.78, 0.16), at(0.92, 0)];
      if (pieces.some((other) => other !== t && !disjoint(pts, other.pts))) continue;
      const flap = { pts, name: t.name };
      const { width, height } = paperBounds(board, flap);
      const fit = Math.min(w / width, h / height);
      if (fit > best) {
        best = fit;
        selected = { board, flap };
      }
    }
  }
  if (!selected) throw new Error("No free edge for the closure flap");
  selected.board.flap = selected.flap;
  return Math.floor(10 * 2 * usableFraction * best) / 10;
}

const plans = new Map<string, { pages: (StripBoard | ChainBoard)[]; max: number }[]>();
function layouts(n: Variant, format: number) {
  const key = n + "-" + format;
  if (!plans.has(key)) {
    const [, w, h] = formats[format];
    const options = [...connectedPlans(n), [packing(n)], ...boards[n].map(repeatBoard)]
      .map((pages) => ({ pages, max: addFlap(pages, n, w, h) }))
      .sort(
        (a, b) =>
          a.pages.length - b.pages.length ||
          runCount(a.pages) - runCount(b.pages) ||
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
export function winding([[x, y], [a, b], [u, v]]: Point[]) {
  return Math.sign((a - x) * (v - y) - (b - y) * (u - x));
}
export function geometry(model: Model, n: Variant, board: Board = packing(n)): Piece[][] {
  if ("items" in board) return stripGeometry(model, board);
  if ("runs" in board)
    return board.runs.map(({ shape, offset, reverse, y }) =>
      shape.items.map((t, i) => {
        const back = t.back !== reverse;
        const pts = t.pts.map(([u, v]): Point => [
          board.width / 2 + (u - shape.width / 2) * stripScale,
          y + shape.height / 2 + (v - shape.height / 2) * (reverse ? -1 : 1) * stripScale,
        ]);
        return {
          pts,
          order: t.order,
          back,
          name: "ABC"[Math.floor((offset + i) / n)] + (back ? "′" : "") + ((i % n) + 1),
          pic: model.pictures[t.id * t.sign * (reverse ? -1 : 1)],
        };
      }),
    );
  // Keep the two sides of each physical triangle consecutive through all cuts.
  const source = stripGeometry(model, packing(n))
    .flat()
    .sort(
      (a, b) =>
        a.name.replace("′", "").localeCompare(b.name.replace("′", "")) ||
        Number(a.back) - Number(b.back),
    );
  return board.triangles.map((cell, i) => {
    const t = source[board.offset + i];
    // Preserve corner 0 and the winding, including the mirrored backs.
    const [a, b, c] = cell;
    return [{ ...t, pts: winding(cell) === winding(t.pts) ? cell : [a, c, b] }];
  });
}
// Taping splits the first piece into two single-sided ends.
export function tapeEnd(n: Variant) {
  return 3 * n + 1;
}

export function pieceNumbers(model: Model, { n, printStyle }: Pick<Size, "n" | "printStyle">) {
  const numbers = new Map<Picture, string>();
  flatStrip(n, model.initial).forEach(({ id, sign }, i) => {
    numbers.set(model.pictures[id * sign], String(i + 1));
    numbers.set(
      model.pictures[-id * sign],
      printStyle === "taping" && i === 0 ? String(tapeEnd(n)) : i + 1 + "′",
    );
  });
  return numbers;
}
export function sideBadge(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  number: string,
  pic: Picture,
  blank = false,
) {
  c.save();
  c.translate(x, y);
  c.scale(0.001, 0.001);
  c.beginPath();
  c.arc(0, 0, 222, 0, Math.PI * 2);
  c.fillStyle = number.endsWith("′") ? "#ffe5cf" : "white";
  c.fill();
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = "#151515";
  c.font = "bold 164px sans-serif";
  c.fillText(number, 0, -36);
  c.fillStyle = "#48433f";
  c.font = "bold 95px sans-serif";
  c.fillText(blank ? "blank" : triangleName(pic), 0, 100);
  c.restore();
}
export function triangleName(pic: Picture) {
  return faceLetter(pic.face) + (tileFor(pic.sector) + 1);
}
// A physical alignment mark stays on vertex 0 when a piece turns over.
// The face centre, in contrast, follows the photo's own editor coordinates.
export function alignmentDot(c: CanvasRenderingContext2D, x: number, y: number) {
  c.beginPath();
  c.arc(x, y, 0.043, 0, Math.PI * 2);
  c.fillStyle = "#ff681b";
  c.fill();
  c.strokeStyle = "white";
  c.lineWidth = 0.037;
  c.stroke();
  c.strokeStyle = "#141414";
  c.lineWidth = 0.018;
  c.stroke();
}
export function faceArc(c: CanvasRenderingContext2D, x: number, y: number, angle: number) {
  c.beginPath();
  c.arc(x, y, 0.239, angle - Math.PI / 6, angle + Math.PI / 6);
  c.strokeStyle = "white";
  c.lineWidth = 0.055;
  c.stroke();
  c.strokeStyle = "#141414";
  c.lineWidth = 0.024;
  c.stroke();
}
export function cornerMarks(
  c: CanvasRenderingContext2D,
  pts: Point[],
  pic: Picture | null,
  match: boolean,
) {
  const x = (pts[0][0] + pts[1][0] + pts[2][0]) / 3,
    y = (pts[0][1] + pts[1][1] + pts[2][1]) / 3;
  if (pic) {
    const [u, v] = pts[pic.uv.findIndex(([a, b]) => a === 0 && b === 0)];
    faceArc(c, u, v, Math.atan2(y - v, x - u));
  }
  if (match) {
    const [a, b] = pts[0];
    alignmentDot(c, a + 0.23 * (x - a), b + 0.23 * (y - b));
  }
}
function drawKey(
  c: CanvasRenderingContext2D,
  strip: Piece[],
  loose: boolean,
  numbers: Map<Picture, string>,
) {
  strip.forEach(({ order, pts, pic }, i) => {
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
      if (strip.length > 1 && a === o && !crease) {
        c.lineWidth = 0.035;
        c.strokeStyle = "#006799";
        c.stroke();
      }
      if (crease) {
        c.lineWidth = 0.012;
        c.strokeStyle = "#191919";
        c.stroke();
      }
    }
    c.setLineDash([]);
    const x = (o[0] + l[0] + r[0]) / 3,
      y = (o[1] + l[1] + r[1]) / 3;
    cornerMarks(c, pts, pic, loose || i === 0 || i === strip.length - 1);
    sideBadge(c, x, y, numbers.get(pic)!, pic);
  });
}
function drawFinish(c: CanvasRenderingContext2D, board: Board, strips: Piece[][], scale: number) {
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
    }
  }
  c.stroke();
}
export function sheet(
  project: Size & { faces: Face[] },
  model: Model,
  dpi = 300,
  guide: boolean = false,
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
  const board = size.pages[page] ?? packing(n);
  const { width, height, left, top } = paperBounds(board);
  if (!guide && !size.fits) throw new RangeError("Diameter does not fit the selected paper");
  const scale = guide
    ? 0.95 * Math.min(canvas.width / width, canvas.height / height)
    : (size.scale * dpi) / 25.4;
  c.translate((canvas.width - width * scale) / 2, (canvas.height - height * scale) / 2);
  c.scale(scale, scale);
  c.translate(-left, -top);
  const strips = geometry(model, n, board);
  const previewScale = dpi < 200 ? scale : 0;
  for (const strip of strips)
    for (const { pts, pic } of strip) triangle(c, pts, pic, faces, previewScale, 0.7 / scale);
  if (guide) {
    const numbers = pieceNumbers(model, project);
    for (const strip of strips) drawKey(c, strip, project.printStyle === "taping", numbers);
  } else drawFinish(c, board, strips, size.scale);
  if ("flap" in board && board.flap) {
    const [a, ...rest] = board.flap.pts;
    c.beginPath();
    c.moveTo(...a);
    for (const pt of rest) c.lineTo(...pt);
    c.lineTo(...a);
    if (guide) {
      c.fillStyle = "#ffe5cf";
      c.fill();
    }
    c.lineWidth = guide ? 0.014 : 0.13 / size.scale;
    c.strokeStyle = guide ? "#b33512" : "#555";
    c.stroke();
  }
  return canvas;
}
