import { section } from "./model";
import { triangle, path, H } from "./render";
export const formats = [
  ["A4", 297, 210],
  ["US Letter", 279.4, 215.9],
  ["4 × 6 in", 152.4, 101.6],
  ["5 × 7 in", 177.8, 127],
];
export const count = (format) => (format < 2 ? 2 : 4);
export function instructions(n) {
  return [
    [
      "Cut the outlines",
      "Use thin, flexible paper. Keep each group of " +
        n +
        " triangles connected. Cut on solid lines only.",
    ],
    [
      "Make three strips",
      "Glue each front to its matching back, blank sides together. Match the end dots. Let dry and crease each dashed line both ways.",
    ],
    [
      "Orient each strip",
      "Use the front diagram above. Start at triangle 1 and count along the strip. Each fold moves the entire remaining tail.",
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
      "Arrange A, B, C clockwise with dots at the center and photo 1 up. Tape the end edge of each strip to the start of the next, including C to A. Join only the end leaves.",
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
function panel(c, model, faces, j, x, y, w, h, back = false, guide = false) {
  const pieces = section(model.initial, j),
    n = pieces.length;
  const angle = n === 3 ? Math.PI / 3 : 0;
  const trans = ([x, y]) => [
    (back ? -1 : 1) * (x * Math.cos(angle) - y * Math.sin(angle)),
    x * Math.sin(angle) + y * Math.cos(angle),
  ];
  const points = pieces.flatMap((l) => l.pts.map(trans));
  const bounds = [0, 1].map((k) => [
    Math.min(...points.map((p) => p[k])),
    Math.max(...points.map((p) => p[k])),
  ]);
  const scale = Math.min(...bounds.map(([a, b], i) => (i ? h : w) / (b - a)));
  c.save();
  c.translate(x + w / 2, y + h / 2);
  c.scale(scale, scale);
  c.translate(...bounds.map(([a, b]) => -(a + b) / 2));
  pieces.forEach(({ id, sign, pts }, i) =>
    triangle(c, pts.map(trans), model.pictures[id * sign * (back ? -1 : 1)], faces),
  );
  pieces.forEach(({ order, pts }, i) => {
    const [o, l, r] = order.map((v) => trans(pts[v]));
    for (const [a, b, crease] of [
      [l, r, false],
      [o, l, i > 0],
      [o, r, i < n - 1],
    ]) {
      if ((a === l && b === r) || (a === o && b === l && i === 0) || (a === o && b === r)) {
        c.beginPath();
        c.moveTo(...a);
        c.lineTo(...b);
        c.setLineDash([]);
        c.lineWidth = crease ? 0.012 : 0.006;
        c.strokeStyle = crease ? "#fffd" : "#222";
        c.stroke();
        if (crease) {
          c.setLineDash([0.045, 0.04]);
          c.strokeStyle = "#222";
          c.lineWidth = 0.004;
          c.stroke();
        }
      }
    }
    if (i === 0 || i === n - 1) {
      const [x, y] = trans(pts[0]);
      c.beginPath();
      c.arc(
        x * 0.93 + ((o[0] + l[0] + r[0]) * 0.07) / 3,
        y * 0.93 + ((o[1] + l[1] + r[1]) * 0.07) / 3,
        0.014,
        0,
        2 * Math.PI,
      );
      c.fillStyle = "#111";
      c.fill();
      c.strokeStyle = "white";
      c.setLineDash([]);
      c.lineWidth = 0.005;
      c.stroke();
    }
    if (guide) {
      const x = (o[0] + l[0] + r[0]) / 3,
        y = (o[1] + l[1] + r[1]) / 3;
      c.beginPath();
      c.arc(x, y, 0.155, 0, Math.PI * 2);
      c.fillStyle = "white";
      c.fill();
      label(c, i + 1, x, y + 0.066, 0.19, true, true);
    }
  });
  c.restore();
}
export function sheet(project, model, page, dpi = 300) {
  const { faces, n, format } = project,
    [name, w, h] = formats[format],
    canvas = document.createElement("canvas");
  canvas.width = Math.round((w * dpi) / 25.4);
  canvas.height = Math.round((h * dpi) / 25.4);
  const c = canvas.getContext("2d");
  c.scale(canvas.width / w, canvas.height / h);
  c.fillStyle = "white";
  c.fillRect(0, 0, w, h);
  const guide = page === count(format) - 1,
    split = format >= 2;
  label(
    c,
    "Foldlet   /   " +
      n +
      " faces   /   " +
      (guide ? "Assembly guide" : split ? "Section " + "ABC"[page] : "Cut template"),
    w * 0.06,
    h * 0.09,
    w * 0.021,
    true,
  );
  label(c, name + "    ·    " + (page + 1) + " / " + count(format), w * 0.78, h * 0.09, w * 0.014);
  if (!guide) {
    const cols = split ? 1 : 3,
      wide = split && n !== 4;
    for (let j = 0; j < cols; j++)
      for (let r = 0; r < 2; r++) {
        const id = split ? page : j;
        const dw = (w * 0.89) / (wide ? 1 : cols * (split ? 2 : 1)),
          dh = (h * 0.76) / (split && !wide ? 1 : 2);
        const x = w * 0.055 + (wide ? 0 : split ? r : j) * dw,
          y = h * 0.13 + (wide || !split ? r : 0) * dh;
        label(
          c,
          "ABC"[id] + (r ? "  ·  Back" : "  ·  Front"),
          x + dw / 2,
          y + h * 0.027,
          w * 0.014,
          true,
          true,
        );
        panel(c, model, faces, id, x + dw * 0.025, y + h * 0.047, dw * 0.95, dh - h * 0.065, !!r);
      }
    label(
      c,
      "Solid lines  /  cut       ·       Dashed lines  /  fold       ·       Dots  /  center corners",
      w * 0.06,
      h * 0.94,
      w * 0.014,
    );
  } else {
    for (let j = 0; j < 3; j++) {
      label(c, "ABC"[j] + "   ·   Front", w * (0.2 + 0.3 * j), h * 0.15, w * 0.014, true, true);
      panel(c, model, faces, j, w * (0.06 + j * 0.3), h * 0.17, w * 0.28, h * 0.215, false, true);
    }
    instructions(n).forEach(([title, desc], i) => {
      const x = w * (0.055 + (i % 2) * 0.46),
        y = h * (0.45 + 0.18 * Math.floor(i / 2));
      label(c, i + 1 + ". " + title, x, y, w * 0.016, true);
      let line = "",
        dy = y + w * 0.019;
      for (const word of desc.split(" ")) {
        if ((line + word).length > 58) {
          label(c, line, x, dy, w * 0.0135);
          line = "";
          dy += w * 0.016;
        }
        line += word + " ";
      }
      label(c, line, x, dy, w * 0.0135);
    });
  }
  return canvas;
}
