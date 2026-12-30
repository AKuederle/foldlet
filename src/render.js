import { Vector3, Euler } from "three";
import { point, top, flip, key } from "./model.js";
export const H = Math.sqrt(3) / 2;
// Number the top wedge first and continue clockwise.
export const sectorFor = (tile) => (tile + 4) % 6;
export const tileFor = (sector) => (sector + 2) % 6;
export function wedgeAt({ x, y }) {
  return tileFor((Math.floor((Math.atan2(y, x) * 3) / Math.PI) + 6) % 6);
}
function vertices(i) {
  const s = sectorFor(i);
  return [[0, 0], point(s), point(s + 1)];
}
export function centerOf(tile) {
  if (Array.isArray(tile)) {
    const pts = tile.flatMap(vertices);
    const mid = (d) => {
      const values = pts.map((p) => p[d]);
      return (Math.min(...values) + Math.max(...values)) / 2;
    };
    return { x: mid(0), y: mid(1) };
  }
  const s = sectorFor(tile),
    a = point(s),
    b = point(s + 1);
  return { x: Math.round((a[0] + b[0]) / 1.5) / 2, y: (Math.sign(a[1] + b[1]) * H) / 2 };
}
export function outline(tile) {
  const c = centerOf(tile);
  return (Array.isArray(tile) ? tile.flatMap(vertices) : vertices(tile)).map(([x, y]) => [
    x - c.x,
    y - c.y,
  ]);
}
// Project cutout corners onto the rotated photo axes. The center must stay
// within both intervals so even the sharpest corner is covered.
export function crop(f, tile) {
  const angle = (f.r * Math.PI) / 2,
    c = Math.cos(angle),
    s = Math.sin(angle);
  const project = (x, y) => [x * f.flip * c + y * s, -x * f.flip * s + y * c];
  const pts = outline(tile).map(([x, y]) => project(x, y));
  const [u, v] = project(f.x, f.y);
  const xs = pts.map((p) => p[0]),
    ys = pts.map((p) => p[1]);
  const scale =
    (Math.max(
      (Math.max(...xs) - Math.min(...xs)) / f.img.width,
      (Math.max(...ys) - Math.min(...ys)) / f.img.height,
    ) *
      f.zoom) /
    100;
  const w = f.img.width * scale,
    h = f.img.height * scale;
  function clamp(pos, coords, len) {
    return Math.max(Math.max(...coords) - len / 2, Math.min(Math.min(...coords) + len / 2, pos));
  }
  const a = clamp(u, xs, w),
    b = clamp(v, ys, h);
  return { w, h, x: f.flip * (a * c - b * s), y: a * s + b * c };
}
export function drawPhoto(c, f, tile) {
  const { w, h, x, y } = crop(f, tile);
  c.save();
  c.translate(x, y);
  c.scale(f.flip, 1);
  c.rotate((f.r * Math.PI) / 2);
  c.drawImage(f.img, -w / 2, -h / 2, w, h);
  c.restore();
}
function paint(c, face, sector) {
  const tile = tileFor(sector);
  const f = face.tiles[tile];
  if (f.empty) {
    c.fillStyle = "#ecebe7";
    c.fillRect(-2, -2, 4, 4);
    return;
  }
  const center = centerOf(tile);
  c.save();
  c.translate(center.x, center.y);
  drawPhoto(c, f, tile);
  c.restore();
}
export function path(c, pts) {
  c.beginPath();
  for (const [x, y] of pts) c.lineTo(x, y);
  c.closePath();
}
export function triangle(c, pts, pic, faces) {
  const [a, b, d] = pic.uv,
    [A, B, D] = pts;
  const cross = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
  const col = (i, j, sign) =>
    (((B[i] - A[i]) * (d[j] - a[j]) - (D[i] - A[i]) * (b[j] - a[j])) * sign) / cross;
  c.save();
  path(c, pts);
  c.clip();
  c.translate(...A);
  c.transform(col(0, 1, 1), col(1, 1, 1), col(0, 0, -1), col(1, 0, -1), 0, 0);
  c.translate(-a[0], -a[1]);
  paint(c, faces[pic.face], pic.sector);
  c.restore();
}
export function draw(canvas, f, thumb = false, wedge) {
  if (wedge != null) {
    const c = canvas.getContext("2d"),
      s = canvas.width;
    c.setTransform(s, 0, 0, s, s / 2, s / 2);
    c.clearRect(-0.5, -0.5, 1, 1);
    drawPhoto(c, f, wedge);
    path(c, outline(wedge));
    c.rect(-1, -1, 2, 2);
    c.fillStyle = "#10101288";
    c.fill("evenodd");
    return;
  }
  const c = canvas.getContext("2d"),
    s = canvas.width / (thumb ? 1.66 : 2);
  c.setTransform(s, 0, 0, s, canvas.width / 2, canvas.height / 2);
  c.clearRect(-2, -2, 4, 4);
  if (!f.tiles) {
    // The photo picker shows uncropped square thumbnails.
    const { img } = f;
    const edge = Math.min(img.width, img.height);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(
      img,
      (img.width - edge) / 2,
      (img.height - edge) / 2,
      edge,
      edge,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    return;
  }
  for (let i = 0; i < 6; i++) {
    c.save();
    path(c, [[0, 0], point(i), point(i + 1)]);
    c.clip();
    paint(c, f, i);
    c.restore();
  }
  if (thumb) return;
  for (let n = 0; n < 6; n++) {
    c.save();
    c.rotate((n * Math.PI) / 3);
    path(c, [
      [0, 0],
      [1, 0],
      [0.5, H],
    ]);
    c.fillStyle = ["#ffffff0d", "#00000014", "#ffffff08", "#00000012", "#ffffff0a", "#00000005"][n];
    c.fill();
    c.strokeStyle = "#ffffffb0";
    c.lineWidth = 0.0026;
    c.stroke();
    c.restore();
  }
  const selected = f.highlight ?? [f.selected];
  for (let j = 0; j < 6; j++) {
    const i = sectorFor(j);
    const active = selected.includes(j);
    const [x, y] = point(i),
      [u, v] = point(i + 1);
    if (f.tiles[j].empty || f.selecting) {
      c.save();
      c.translate((x + u) / 3, (y + v) / 3);
      c.beginPath();
      c.arc(0, 0, 0.098, 0, Math.PI * 2);
      c.fillStyle = active && f.selecting ? "#f55328" : "#ffffffeb";
      c.fill();
      c.lineWidth = 0.014;
      c.strokeStyle = active && f.selecting ? "white" : "#595954";
      c.beginPath();
      if (f.selecting) {
        if (active) {
          c.moveTo(-0.048, 0);
          c.lineTo(-0.012, 0.036);
          c.lineTo(0.05, -0.034);
        } else c.arc(0, 0, 0.065, 0, Math.PI * 2);
      } else {
        c.moveTo(-0.045, 0);
        c.lineTo(0.045, 0);
        c.moveTo(0, -0.045);
        c.lineTo(0, 0.045);
      }
      c.stroke();
      c.restore();
    }
    if (!active) continue;

    path(c, [[0, 0], point(i), point(i + 1)]);
    c.save();
    c.clip();
    // In the normal view the orange border encloses the group as a unit.
    if (!f.selecting) {
      c.beginPath();
      if (!selected.includes((j + 5) % 6)) c.moveTo(0, 0);
      c.lineTo(x, y);
      c.lineTo(u, v);
      if (!selected.includes((j + 1) % 6)) c.lineTo(0, 0);
    }
    for (const [color, width] of [
      ["white", 0.038],
      ["#f55328", 0.024],
    ]) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.stroke();
    }
    c.restore();
  }
}
// Orthographic projection. Adjacent unit spokes keep a dot product of 1/2
// throughout a pinch, so every panel remains an equilateral triangle.
export function render3d(canvas, model, faces, state, tilt, fold) {
  const c = canvas.getContext("2d"),
    scale = canvas.width * 0.46;
  c.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2);
  c.clearRect(-2, -2, 4, 4);
  const { amount = 0, k = 0, back = false, spin = 0 } = fold;
  const a = (amount * Math.PI) / 2,
    s = Math.sin(a),
    q = Math.cos(a);
  const b = Math.atan2(2 * s, q) - Math.acos(Math.min(1, 1 / Math.hypot(q, 2 * s)));
  const direction = back ? 1 : -1;
  const rotation = new Euler(tilt[0] + spin, tilt[1], 0, "YXZ");
  function vertex(i) {
    if (i < 0) return new Vector3(0, 0, (-direction * s) / 2).applyEuler(rotation);
    const angle = i % 2 === k ? b : a,
      [x, y] = point(i);
    return new Vector3(
      x * Math.cos(angle),
      y * Math.cos(angle),
      direction * (Math.sin(angle) - s / 2),
    ).applyEuler(rotation);
  }
  const underside = flip(state);
  state
    .map((t, i) => {
      const p = [vertex(-1), vertex(i), vertex(i + 1)];
      const normal = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0])).normalize();
      const front = normal.z >= 0,
        l = front ? top(t) : top(underside[5 - i]);
      const pts = [];
      l.v.forEach((v, j) => {
        const u = p[front || !j ? j : 3 - j];
        pts[v] = [u.x, u.y];
      });
      return {
        pts,
        z: p[1].z + p[2].z,
        pic: model.pictures[key(l)],
        shade: 1 - Math.abs(normal.z),
      };
    })
    .sort((a, b) => a.z - b.z)
    .forEach(({ pts, pic, shade }) => {
      triangle(c, pts, pic, faces);
      path(c, pts);
      c.fillStyle = "rgba(20,15,12," + shade * 0.36 + ")";
      c.fill();
      c.lineWidth = 0.004;
      c.strokeStyle = "#ffffffae";
      c.stroke();
    });

  if (!spin && !amount) {
    for (let i = 0; i < 6; i++) {
      const v = vertex(i).multiplyScalar(0.91);
      c.beginPath();
      c.arc(v.x, v.y, 0.066, 0, Math.PI * 2);
      c.fillStyle = "#fff";
      c.fill();
      c.save();
      c.translate(v.x, v.y);
      c.scale(0.001, 0.001);
      c.font = "bold 80px DM, sans-serif";
      c.textAlign = "center";
      c.fillStyle = "#292923";
      c.fillText(i + 1, 0, 28);
      c.restore();
    }
  }
}
