import { faceName } from "./domain";
import type { Photo, Region, Crop } from "./domain";
import { useLayoutEffect, useEffectEvent, useRef, useState } from "react";
import { RotateCcw, RotateCw, FlipHorizontal2, RefreshCcw, Check } from "lucide-react";
import { crop, outline, drawPhoto } from "./render";
import { faceArc } from "./print";
import { centerUpTile, orientCrop } from "./triangles";
import { useCrop } from "./useCrop";
import { reset } from "./projects";

function radius(rect: DOMRect, tile: Region) {
  const pts = outline(tile);
  const x = Math.max(...pts.map(([x]) => Math.abs(x)));
  const y = Math.max(...pts.map(([, y]) => Math.abs(y)));
  return 0.435 * Math.min(rect.width / x, rect.height / y);
}
function preview(canvas: HTMLCanvasElement, f: Photo, tile: Region) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio, 2);
  const s = radius(rect, tile) * dpr;
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  const c = canvas.getContext("2d")!;
  c.setTransform(s, 0, 0, s, canvas.width / 2, canvas.height / 2);
  drawPhoto(c, f, tile);
  const ids = Array.isArray(tile) ? tile : [tile];
  const points = outline(tile);
  const mask = new Path2D();
  const border = new Path2D();
  const seams = new Path2D();
  ids.forEach((id, i) => {
    const [center, start, end] = points.slice(3 * i, 3 * i + 3);
    mask.moveTo(...center);
    mask.lineTo(...start);
    mask.lineTo(...end);
    mask.closePath();

    // Shared edges are folds. Only the outside of the crop needs a solid outline.
    const edge = ids.includes((id + 5) % 6) ? seams : border;
    edge.moveTo(...center);
    edge.lineTo(...start);
    border.moveTo(...start);
    border.lineTo(...end);
    if (!ids.includes((id + 1) % 6)) border.lineTo(...center);
  });
  mask.rect(-canvas.width / s, -canvas.height / s, (2 * canvas.width) / s, (2 * canvas.height) / s);
  c.fillStyle = "rgba(10,11,14,.62)";
  c.fill(mask, "evenodd");
  c.lineWidth = dpr / s;
  c.strokeStyle = "#ffffff80";
  c.stroke(seams);
  c.lineWidth = (2 * dpr) / s;
  c.strokeStyle = "white";
  c.stroke(border);
  if (typeof tile === "number") {
    const [[x, y], [a, b], [u, v]] = points;
    faceArc(c, x, y, Math.atan2(b + v - 2 * y, a + u - 2 * x));
  }
}
const orientationKey = "fotoflex.centerUp";
export function PhotoEditor({
  dialog,
  photo,
  tile: target,
  existing,
  index,
  save,
  close,
  max,
  grouping,
}: {
  dialog: React.RefObject<HTMLDialogElement | null>;
  photo: Photo;
  tile: Region;
  existing: boolean;
  index: number;
  save: (photo: Photo) => void;
  close: () => void;
  max: number;
  grouping?: boolean;
}) {
  const single = typeof target === "number";
  const [up, setUp] = useState(() => single && localStorage.getItem(orientationKey) === "true");
  const tile = single && up ? centerUpTile : target;
  const [f, set] = useState(() =>
    existing && single && up ? orientCrop(photo, target, centerUpTile) : photo,
  );
  function turnGuide(next: boolean) {
    if (next === up) return;
    try {
      localStorage.setItem(orientationKey, String(next));
    } catch {
      // A full storage quota should not prevent editing.
    }
    setUp(next);
    // Keep the photo in screen coordinates. Clamp only if the new mask exposes an edge.
    const { x, y } = crop(f, next ? centerUpTile : target);
    set({ ...f, x, y });
  }
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    dialog.current!.showModal();
  }, [dialog]);
  const sizeRef = useRef({ w: 0, h: 0 });
  const drawPreview = (el: HTMLCanvasElement, photo: Photo, target: Region) => {
    preview(el, photo, target);
    sizeRef.current = { w: el.width, h: el.height };
  };
  const redraw = useEffectEvent(() => {
    const el = canvas.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio, 2);
    const nextW = Math.round(rect.width * dpr);
    const nextH = Math.round(rect.height * dpr);
    if (nextW === sizeRef.current.w && nextH === sizeRef.current.h) return;
    drawPreview(el, f, tile);
  });
  useLayoutEffect(() => {
    const el = canvas.current;
    const observer = new ResizeObserver(() => redraw());
    observer.observe(el!);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => drawPreview(canvas.current!, f, tile), [f, tile]);
  function edit(patch: Partial<Crop>) {
    const next = { ...f, ...patch };
    const { x, y } = crop(next, tile);
    set({ ...next, x, y });
  }
  const handlers = useCrop(canvas, f, edit, max, {
    position(e) {
      const r = canvas.current!.getBoundingClientRect(),
        s = radius(r, tile);
      return {
        x: (e.clientX - r.left - r.width / 2) / s,
        y: (e.clientY - r.top - r.height / 2) / s,
      };
    },
    width: (photo) => crop(photo, tile).w,
  });
  const degrees = Math.round(f.r * f.flip * 900) / 10;
  const angle = degrees % 360 === 180 ? 180 : (((degrees % 360) + 540) % 360) - 180;
  function adjust(r: number, zoom: number) {
    const delta = (((r - f.r) * Math.PI) / 2) * f.flip;
    const scale = crop({ ...f, r, zoom }, tile).w / crop(f, tile).w;
    edit({
      r,
      zoom,
      x: scale * (f.x * Math.cos(delta) - f.y * Math.sin(delta)),
      y: scale * (f.x * Math.sin(delta) + f.y * Math.cos(delta)),
    });
  }
  return (
    <dialog className="photoEditor" ref={dialog} onCancel={close} aria-label="Edit photo">
      <div className="editHeader">
        <button onClick={close}>Cancel</button>
        <strong>
          {faceName(index)}
          <span>
            {Array.isArray(target)
              ? target.length === 6
                ? "Whole face"
                : target.length + " triangles"
              : "Triangle " + (target + 1)}
          </span>
        </strong>
        <button
          className="primary"
          onClick={() => save(single && up ? orientCrop(f, centerUpTile, target) : f)}
        >
          <Check />
          {grouping ? "Group" : "Done"}
        </button>
      </div>
      {single && (
        <div className="guideOrientation" role="group" aria-label="Triangle guide orientation">
          <button aria-pressed={!up} onClick={() => turnGuide(false)}>
            As placed
          </button>
          <button aria-pressed={up} onClick={() => turnGuide(true)}>
            Center up
          </button>
        </div>
      )}
      <canvas
        ref={canvas}
        id="detailPhoto"
        tabIndex={0}
        aria-label="Drag to pan. Pinch or scroll to zoom. Twist to rotate."
        {...handlers}
      />
      <div className="editPanel">
        <div className="editActions" role="group" aria-label="Transform photo">
          <button
            aria-label="Rotate left 90 degrees"
            title="Rotate left"
            onClick={() => adjust(f.r - f.flip, f.zoom)}
          >
            <RotateCcw />
          </button>
          <button
            aria-label="Rotate right 90 degrees"
            title="Rotate right"
            onClick={() => adjust(f.r + f.flip, f.zoom)}
          >
            <RotateCw />
          </button>
          <button
            aria-label="Flip horizontally"
            title="Flip horizontally"
            onClick={() => edit({ flip: f.flip === 1 ? -1 : 1, x: -f.x })}
          >
            <FlipHorizontal2 />
          </button>
          <button onClick={() => edit(reset)}>
            <RefreshCcw /> Reset
          </button>
        </div>
        <label>
          Angle
          <input
            type="range"
            aria-label="Rotation in degrees"
            min="-180"
            max="180"
            step=".1"
            value={angle}
            style={{ "--fill": (angle + 180) / 3.6 + "%" }}
            onChange={(e) => adjust((+e.target.value / 90) * f.flip, f.zoom)}
          />
          <output>{angle.toFixed(1)}°</output>
        </label>
        <label>
          Zoom
          <input
            id="zoom"
            aria-label="Zoom percentage"
            type="range"
            min="100"
            max={max}
            value={f.zoom}
            style={{ "--fill": (100 * (f.zoom - 100)) / (max - 100) + "%" }}
            onChange={(e) => adjust(f.r, +e.target.value)}
          />
          <output>{Math.round(f.zoom)}%</output>
        </label>
      </div>
    </dialog>
  );
}
