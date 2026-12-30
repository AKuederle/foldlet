import type { Photo, Face, Tile, Point, Crop, Region, Position } from "./domain.ts";
import type { Picture, Model, State } from "./model.ts";
type Ctx = CanvasRenderingContext2D;
type DisplayFace = Face & { highlight?: number[]; selecting?: boolean };
type Sprite = Photo & {
  canvas: HTMLCanvasElement;
  ctx: Ctx;
  ppu: number;
  ox: number;
  oy: number;
  w: number;
  h: number;
  pattern: CanvasPattern | null;
};
export type Fold = { amount?: number; k?: number | null; spin?: number; back?: boolean };
import { point, top, flip, key } from "./model.ts";
export const H = Math.sqrt(3) / 2;
const SPOKES = Array.from({ length: 6 }, (_, i) => point(i));
const SECTOR_BOUNDS = Array.from({ length: 6 }, (_, s) => {
  const a = SPOKES[s],
    b = SPOKES[(s + 1) % 6];
  return [
    Math.min(0, a[0], b[0]),
    Math.min(0, a[1], b[1]),
    Math.max(0, a[0], b[0]),
    Math.max(0, a[1], b[1]),
  ];
});
const SPRITE_PAD = 2;
// Number the top wedge first and continue clockwise.
export const sectorFor = (tile: number) => (tile + 4) % 6;
export const tileFor = (sector: number) => (sector + 2) % 6;
export function wedgeAt({ x, y }: Position) {
  return tileFor((Math.floor((Math.atan2(y, x) * 3) / Math.PI) + 6) % 6);
}
function vertices(i: number): Point[] {
  const s = sectorFor(i);
  return [[0, 0], point(s), point(s + 1)];
}
export function centerOf(tile: Region) {
  if (Array.isArray(tile)) {
    const pts = tile.flatMap(vertices);
    const mid = (d: number) => {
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
export function outline(tile: Region): Point[] {
  const c = centerOf(tile);
  return (Array.isArray(tile) ? tile.flatMap(vertices) : vertices(tile)).map(([x, y]) => [
    x - c.x,
    y - c.y,
  ]);
}
// Project cutout corners onto the rotated photo axes. The center must stay
// within both intervals so even the sharpest corner is covered.
export function crop(f: Crop & { img: { width: number; height: number } }, tile: Region) {
  const angle = (f.r * Math.PI) / 2,
    c = Math.cos(angle),
    s = Math.sin(angle);
  const project = (x: number, y: number) => [x * f.flip * c + y * s, -x * f.flip * s + y * c];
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
  function clamp(pos: number, coords: number[], len: number) {
    return Math.max(Math.max(...coords) - len / 2, Math.min(Math.min(...coords) + len / 2, pos));
  }
  const a = clamp(u, xs, w),
    b = clamp(v, ys, h);
  return { w, h, x: f.flip * (a * c - b * s), y: a * s + b * c };
}
export function drawPhoto(c: Ctx, f: Photo, tile: Region, source: CanvasImageSource = f.img) {
  const { w, h, x, y } = crop(f, tile);
  c.save();
  c.translate(x, y);
  c.scale(f.flip, 1);
  c.rotate((f.r * Math.PI) / 2);
  c.drawImage(source, -w / 2, -h / 2, w, h);
  c.restore();
}
function paint(
  c: Ctx,
  face: Face,
  sector: number,
  sourceFor?: typeof thumbSource | null,
  pixelScale = 0,
) {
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
  let source: CanvasImageSource = f.img;
  if (sourceFor) {
    if (pixelScale > 0) {
      const { w, h } = crop(f, tile);
      if (w * pixelScale <= THUMB_SOURCE_MAX && h * pixelScale <= THUMB_SOURCE_MAX) {
        source = sourceFor(f.img);
      }
    } else {
      source = sourceFor(f.img);
    }
  }
  drawPhoto(c, f, tile, source);
  c.restore();
}
export function path(c: Ctx, pts: Point[]) {
  c.beginPath();
  for (const [x, y] of pts) c.lineTo(x, y);
  c.closePath();
}
function mapping(pts: Point[], uv: Point[]): [number, number, number, number, number, number] {
  const [a, b, d] = uv,
    [A, B, D] = pts;
  const cross = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
  const col = (i: number, j: number, sign: number) =>
    (((B[i] - A[i]) * (d[j] - a[j]) - (D[i] - A[i]) * (b[j] - a[j])) * sign) / cross;
  const xx = col(0, 1, 1),
    yx = col(1, 1, 1),
    xy = col(0, 0, -1),
    yy = col(1, 0, -1);
  return [xx, yx, xy, yy, A[0] - xx * a[0] - xy * a[1], A[1] - yx * a[0] - yy * a[1]];
}

function clipTriangle(c: Ctx, pts: Point[], uv: Point[], bleed = 0) {
  c.save();
  // Expand only the clip to cover subpixel seams between printed photos.
  const [a, b, d] = pts;
  const cx = (a[0] + b[0] + d[0]) / 3,
    cy = (a[1] + b[1] + d[1]) / 3;
  path(
    c,
    bleed
      ? pts.map(([x, y]) => [x + ((x - cx) * bleed * 3) / H, y + ((y - cy) * bleed * 3) / H])
      : pts,
  );
  c.clip();
  c.transform(...mapping(pts, uv));
}

export function triangle(
  c: Ctx,
  pts: Point[],
  pic: Picture,
  faces: Face[],
  previewScale = 0,
  bleed = 0,
) {
  clipTriangle(c, pts, pic.uv, bleed);
  paint(c, faces[pic.face], pic.sector, previewScale > 0 ? thumbSource : null, previewScale);
  c.restore();
}
const thumbnailCache = new WeakMap<object, Map<string, HTMLCanvasElement>>();
const thumbSourceCache = new WeakMap<HTMLImageElement, HTMLCanvasElement>();
const THUMB_SOURCE_MAX = 768;
const hexBaseCache = new WeakMap<HTMLCanvasElement, { tiles: Tile[]; canvas: HTMLCanvasElement }>();

function thumbSource(img: HTMLImageElement) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!(w > THUMB_SOURCE_MAX || h > THUMB_SOURCE_MAX)) return img;
  let cached = thumbSourceCache.get(img);
  if (cached) return cached;
  const scale = THUMB_SOURCE_MAX / Math.max(w, h);
  cached = document.createElement("canvas");
  cached.width = Math.max(1, Math.round(w * scale));
  cached.height = Math.max(1, Math.round(h * scale));
  const ctx = cached.getContext("2d");
  if (!ctx) return img;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "medium";
  ctx.drawImage(img, 0, 0, cached.width, cached.height);
  thumbSourceCache.set(img, cached);
  return cached;
}

function drawWedgeThumb(canvas: HTMLCanvasElement, f: Photo, wedge: number) {
  const c = canvas.getContext("2d")!,
    s = canvas.width;
  c.setTransform(s, 0, 0, s, s / 2, s / 2);
  c.clearRect(-0.5, -0.5, 1, 1);
  drawPhoto(c, f, wedge, thumbSource(f.img));
  path(c, outline(wedge));
  c.rect(-1, -1, 2, 2);
  c.fillStyle = "#10101288";
  c.fill("evenodd");
}

function drawFaceHex(
  canvas: HTMLCanvasElement,
  f: Face,
  useThumbSource = false,
  sizeAware = false,
) {
  const c = canvas.getContext("2d")!,
    s = Math.min(canvas.width / 2, canvas.height / (2 * H));
  const sourceFor = useThumbSource || sizeAware ? thumbSource : null;
  const pixelScale = useThumbSource ? 0 : sizeAware ? s : 0;
  c.setTransform(s, 0, 0, s, canvas.width / 2, canvas.height / 2);
  c.clearRect(-2, -2, 4, 4);
  if (isWholeFaceGroup(f)) {
    c.save();
    path(c, SPOKES);
    c.clip();
    paint(c, f, sectorFor(0), sourceFor, pixelScale);
    c.restore();
    return;
  }
  for (let i = 0; i < 6; i++) {
    c.save();
    path(c, [[0, 0], point(i), point(i + 1)]);
    c.clip();
    paint(c, f, i, sourceFor, pixelScale);
    c.restore();
  }
}

function drawThumbnail(canvas: HTMLCanvasElement, face: Face | Photo, wedge?: number) {
  const identity = "tiles" in face ? face.tiles : face;
  let sizes = thumbnailCache.get(identity);
  if (!sizes) {
    sizes = new Map<string, HTMLCanvasElement>();
    thumbnailCache.set(identity, sizes);
  }
  const { width, height } = canvas;
  const key = `${wedge ?? "face"}:${width}x${height}`;
  if (!sizes.has(key)) {
    const source = document.createElement("canvas");
    source.width = width;
    source.height = height;
    if ("tiles" in face) drawFaceHex(source, face, width <= 256 && height <= 256);
    else drawWedgeThumb(source, face, wedge!);
    sizes.set(key, source);
  }
  return sizes.get(key)!;
}

export function draw(
  canvas: HTMLCanvasElement,
  f: DisplayFace | Photo,
  thumb = false,
  wedge?: number,
) {
  const { width, height } = canvas;
  let source;
  if (thumb || !("tiles" in f)) source = drawThumbnail(canvas, f, wedge);
  else {
    const base = hexBaseCache.get(canvas);
    source = base?.canvas ?? document.createElement("canvas");
    if (base?.tiles !== f.tiles || source.width !== width || source.height !== height) {
      source.width = width;
      source.height = height;
      drawFaceHex(source, f, false, true);
      hexBaseCache.set(canvas, { tiles: f.tiles, canvas: source });
    }
  }
  const c = canvas.getContext("2d")!;
  c.resetTransform();
  c.clearRect(0, 0, width, height);
  c.drawImage(source, 0, 0);
  if (thumb || !("tiles" in f)) return;
  const s = Math.min(canvas.width / 2, canvas.height / (2 * H));
  c.setTransform(s, 0, 0, s, canvas.width / 2, canvas.height / 2);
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
    ] as const) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.stroke();
    }
    c.restore();
  }
}
export function previewCanvasSize(width: number, height: number, dpr = 1) {
  const side = Math.min(width, height);
  if (!(side > 0)) return 1200;
  const scale = Math.min(Math.max(dpr || 1, 1), 2);
  const px = Math.round(side * scale);
  return Math.max(256, Math.min(1200, px + (px % 2)));
}

// Orthographic projection. Adjacent unit spokes keep a dot product of 1/2
// throughout a pinch, so every panel remains an equilateral triangle.
export function projectPanels(
  model: Model,
  state: State,
  tilt: Point,
  fold: Fold = {},
  underside = flip(state),
) {
  const { amount = 0, k = 0, back = false, spin = 0 } = fold;
  const a = (amount * Math.PI) / 2,
    s = Math.sin(a),
    q = Math.cos(a);
  const b = Math.atan2(2 * s, q) - Math.acos(Math.min(1, 1 / Math.hypot(q, 2 * s)));
  const cb = Math.cos(b),
    sb = Math.sin(b);
  const direction = back ? 1 : -1;
  const rx = tilt[0] + spin,
    ry = tilt[1];
  const cx = Math.cos(rx),
    sx = Math.sin(rx),
    cy = Math.cos(ry),
    sy = Math.sin(ry);
  const rotate = (x: number, y: number, z: number): [number, number, number] => {
    const y1 = y * cx - z * sx;
    const z1 = y * sx + z * cx;
    return [x * cy + z1 * sy, y1, -x * sy + z1 * cy];
  };
  const center = rotate(0, 0, (-direction * s) / 2);
  const spokes = SPOKES.map(([x, y], i) => {
    const cos = i % 2 === k ? cb : q;
    const sin = i % 2 === k ? sb : s;
    return rotate(x * cos, y * cos, direction * (sin - s / 2));
  });
  const panels = state
    .map((t, i) => {
      const p0 = center,
        p1 = spokes[i],
        p2 = spokes[(i + 1) % 6];
      const e1x = p1[0] - p0[0],
        e1y = p1[1] - p0[1],
        e1z = p1[2] - p0[2];
      const e2x = p2[0] - p0[0],
        e2y = p2[1] - p0[1],
        e2z = p2[2] - p0[2];
      const nx = e1y * e2z - e1z * e2y,
        ny = e1z * e2x - e1x * e2z,
        nz = e1x * e2y - e1y * e2x;
      const normalZ = nz / (Math.hypot(nx, ny, nz) || 1);
      const front = normalZ >= 0,
        l = front ? top(t) : top(underside[5 - i]);
      const pts = new Array<Point>(3);
      for (let j = 0; j < 3; j++) {
        const u = j === 0 ? p0 : front ? (j === 1 ? p1 : p2) : j === 1 ? p2 : p1;
        pts[l.v[j]] = [u[0], u[1]];
      }
      return {
        pts,
        z: p1[2] + p2[2],
        pic: model.pictures[key(l)],
        shade: 1 - Math.abs(normalZ),
      };
    })
    .sort((u, v) => u.z - v.z);
  return { spokes, panels };
}

function tileReady(f: Tile): f is Photo {
  return Boolean(f && !f.empty && f.img && f.img.width > 0 && f.img.height > 0);
}

function isWholeFaceGroup(face: Face): face is Face<Photo> {
  const first = face?.tiles?.[0];
  if (!tileReady(first) || !first.group) return false;
  return face.tiles.every((t) => tileReady(t) && t.group === first.group && t.img === first.img);
}

function sameTileConfig(entry: Sprite | undefined, f: Photo, ppu: number) {
  return (
    entry &&
    entry.ppu === ppu &&
    entry.img === f.img &&
    entry.x === f.x &&
    entry.y === f.y &&
    entry.zoom === f.zoom &&
    entry.r === f.r &&
    entry.flip === f.flip &&
    entry.group === f.group
  );
}

export function createPreviewRenderer(canvas: HTMLCanvasElement) {
  const c = canvas.getContext("2d")!;
  const cache = new Map<string, Sprite>();
  const patternMatrix = typeof DOMMatrix === "function" ? new DOMMatrix() : null;
  let cachedState: State | null = null;
  let cachedUnderside: State | null = null;

  function dropEntry(cacheKey: string) {
    const entry = cache.get(cacheKey);
    if (!entry) return;
    entry.canvas.width = 0;
    entry.canvas.height = 0;
    cache.delete(cacheKey);
  }

  function bakeSprite(
    cacheKey: string,
    face: Face,
    sector: number,
    f: Photo,
    bounds: number[],
    ppu: number,
  ) {
    const [minX, minY, maxX, maxY] = bounds;
    const pw = Math.ceil((maxX - minX) * ppu) + SPRITE_PAD * 2;
    const ph = Math.ceil((maxY - minY) * ppu) + SPRITE_PAD * 2;
    const ox = minX - SPRITE_PAD / ppu;
    const oy = minY - SPRITE_PAD / ppu;
    const spriteCanvas = cache.get(cacheKey)?.canvas ?? document.createElement("canvas");
    const entry: Sprite = {
      ...f,
      canvas: spriteCanvas,
      ctx: spriteCanvas.getContext("2d")!,
      ppu,
      ox,
      oy,
      w: pw / ppu,
      h: ph / ppu,
      pattern: null,
    };
    cache.set(cacheKey, entry);
    if (entry.canvas.width !== pw || entry.canvas.height !== ph) {
      entry.canvas.width = pw;
      entry.canvas.height = ph;
    }
    const sctx = entry.ctx;
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.clearRect(0, 0, pw, ph);
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = "high";
    sctx.setTransform(ppu, 0, 0, ppu, -ox * ppu, -oy * ppu);
    paint(sctx, face, sector);
    entry.pattern = c.createPattern(entry.canvas, "no-repeat");
    return entry;
  }

  function spriteFor(faces: Face[], faceIndex: number, sector: number, ppu: number) {
    const face = faces[faceIndex];
    if (!face) return null;
    if (isWholeFaceGroup(face)) {
      for (let s = 0; s < 6; s++) dropEntry(`s:${faceIndex}:${s}`);
      const first = face.tiles[0];
      const faceKey = `f:${faceIndex}`;
      const existing = cache.get(faceKey);
      if (sameTileConfig(existing, first, ppu)) return existing;
      return bakeSprite(faceKey, face, sectorFor(0), first, [-1, -H, 1, H], ppu);
    }
    dropEntry(`f:${faceIndex}`);
    const tile = tileFor(sector);
    const f = face.tiles[tile];
    const sectorKey = `s:${faceIndex}:${sector}`;
    if (!tileReady(f)) {
      dropEntry(sectorKey);
      return null;
    }
    const existing = cache.get(sectorKey);
    if (sameTileConfig(existing, f, ppu)) return existing;
    return bakeSprite(sectorKey, face, sector, f, SECTOR_BOUNDS[sector], ppu);
  }

  const spritePpu = () => Math.min(720, Math.max(1, Math.ceil(canvas.width * 0.46 * 1.25)));

  function warmFace(faces: Face[], faceIndex: number) {
    const face = faces[faceIndex];
    if (!face) return;
    const ppu = spritePpu();
    if (isWholeFaceGroup(face)) {
      spriteFor(faces, faceIndex, 0, ppu);
      return;
    }
    for (let s = 0; s < 6; s++) spriteFor(faces, faceIndex, s, ppu);
  }

  function warmState(model: Model, faces: Face[], state: State) {
    const ppu = spritePpu();
    for (const s of [state, flip(state)]) {
      for (let i = 0; i < 6; i++) {
        const pic = model.pictures[key(top(s[i]))];
        if (pic) spriteFor(faces, pic.face, pic.sector, ppu);
      }
    }
  }

  function render(model: Model, faces: Face[], state: State, tilt: Point, fold: Fold = {}) {
    const width = canvas.width,
      height = canvas.height,
      scale = width * 0.46,
      ppu = spritePpu();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, width, height);
    c.setTransform(scale, 0, 0, scale, width / 2, height / 2);
    c.imageSmoothingEnabled = true;

    if (state !== cachedState) {
      cachedState = state;
      cachedUnderside = flip(state);
    }

    const { amount = 0, spin = 0 } = fold;
    const { spokes, panels } = projectPanels(model, state, tilt, fold, cachedUnderside!);

    c.lineWidth = 0.004;
    c.strokeStyle = "#ffffffae";
    for (let idx = 0; idx < panels.length; idx++) {
      const { pts, pic, shade } = panels[idx];
      const sprite = spriteFor(faces, pic.face, pic.sector, ppu);
      path(c, pts);
      if (!sprite) {
        c.fillStyle = "#ecebe7";
        c.fill();
      } else if (
        sprite.pattern &&
        typeof sprite.pattern.setTransform === "function" &&
        patternMatrix
      ) {
        const [m11, m12, m21, m22, x, y] = mapping(pts, pic.uv);
        if (Math.abs(m11 * m22 - m12 * m21) > 1e-10) {
          const inv = 1 / sprite.ppu;
          patternMatrix.a = m11 * inv;
          patternMatrix.b = m12 * inv;
          patternMatrix.c = m21 * inv;
          patternMatrix.d = m22 * inv;
          patternMatrix.e = x + m11 * sprite.ox + m21 * sprite.oy;
          patternMatrix.f = y + m12 * sprite.ox + m22 * sprite.oy;
          sprite.pattern.setTransform(patternMatrix);
          c.fillStyle = sprite.pattern;
          c.fill();
        }
      } else {
        clipTriangle(c, pts, pic.uv);
        c.drawImage(sprite.canvas, sprite.ox, sprite.oy, sprite.w, sprite.h);
        c.restore();
        path(c, pts);
      }
      if (shade > 1e-4) {
        c.fillStyle = "rgba(20,15,12," + shade * 0.36 + ")";
        c.fill();
      }
      c.stroke();
    }

    if (!spin && !amount) {
      const halfW = width / 2,
        halfH = height / 2,
        radius = 0.066 * scale,
        textOffset = 0.028 * scale;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.fillStyle = "#fff";
      c.beginPath();
      for (let i = 0; i < 6; i++) {
        const vx = halfW + spokes[i][0] * 0.91 * scale;
        const vy = halfH + spokes[i][1] * 0.91 * scale;
        c.moveTo(vx + radius, vy);
        c.arc(vx, vy, radius, 0, Math.PI * 2);
      }
      c.fill();
      c.font = `bold ${(0.08 * scale).toFixed(2)}px DM, sans-serif`;
      c.textAlign = "center";
      c.fillStyle = "#292923";
      for (let i = 0; i < 6; i++) {
        const vx = halfW + spokes[i][0] * 0.91 * scale;
        const vy = halfH + spokes[i][1] * 0.91 * scale;
        c.fillText(String(i + 1), vx, vy + textOffset);
      }
    }
  }

  function dispose() {
    for (const entry of cache.values()) {
      entry.canvas.width = 0;
      entry.canvas.height = 0;
    }
    cache.clear();
    cachedState = null;
    cachedUnderside = null;
  }

  return { render, warmFace, warmState, dispose };
}
