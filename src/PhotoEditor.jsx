import { useLayoutEffect, useEffectEvent, useRef, useState } from "react";
import { RotateCcw, RotateCw, FlipHorizontal2, RefreshCcw, Check } from "lucide-react";
import { crop, outline, path, drawPhoto, H } from "./render";
import { useCrop } from "./useCrop";
import { reset } from "./projects";

function radius(rect, tile) {
  if (Array.isArray(tile)) {
    const pts = outline(tile);
    return (
      0.38 *
      Math.min(
        ...[rect.width, rect.height].map(
          (len, i) => len / Math.max(...pts.map((p) => Math.abs(p[i]))),
        ),
      )
    );
  }
  return Math.min(rect.width, rect.height / H) * 0.38 * (tile == null ? 1 : 2);
}
function preview(canvas, f, tile) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio, 2);
  const s = radius(rect, tile) * dpr;
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  const c = canvas.getContext("2d");
  c.setTransform(s, 0, 0, s, canvas.width / 2, canvas.height / 2);
  drawPhoto(c, f, tile);
  const cutout = () => {
    const points = outline(tile);
    if (!Array.isArray(tile)) {
      path(c, points);
      return;
    }
    c.beginPath();
    for (let i = 0; i < points.length; i += 3) {
      c.moveTo(...points[i]);
      c.lineTo(...points[i + 1]);
      c.lineTo(...points[i + 2]);
      c.closePath();
    }
  };
  cutout();
  c.rect(-canvas.width / s, -canvas.height / s, (2 * canvas.width) / s, (2 * canvas.height) / s);
  c.fillStyle = "rgba(10,11,14,.62)";
  c.fill("evenodd");
  cutout();
  c.lineWidth = (2 * dpr) / s;
  c.strokeStyle = "white";
  c.stroke();
  c.clip();
  const half = tile == null || Array.isArray(tile) ? 1 : 0.5;
  c.beginPath();
  for (const t of [-half / 3, half / 3]) {
    c.moveTo(t, -half);
    c.lineTo(t, half);
    c.moveTo(-half, t * H);
    c.lineTo(half, t * H);
  }
  c.strokeStyle = "#ffffff66";
  c.lineWidth = dpr / s;
  c.stroke();
}
export function PhotoEditor({ photo, tile, index, save, close, max }) {
  const [f, set] = useState(photo);
  const canvas = useRef(),
    dialog = useRef();
  useLayoutEffect(() => {
    dialog.current.showModal();
  }, []);
  const redraw = useEffectEvent(() => preview(canvas.current, f, tile));
  useLayoutEffect(() => {
    const el = canvas.current;
    const observer = new ResizeObserver(() => redraw());
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => preview(canvas.current, f, tile), [f, tile]);
  function edit(patch) {
    const next = { ...f, ...patch };
    const { x, y } = crop(next, tile);
    set({ ...next, x, y });
  }
  const handlers = useCrop(f, edit, true, { x: 0, y: 0 }, () => {}, max, {
    position(e) {
      const r = e.currentTarget.getBoundingClientRect(),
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
  function adjust(r, zoom) {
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
          Face {index + 1}
          {Array.isArray(tile)
            ? " · " + tile.length + " triangles"
            : tile != null
              ? " · Triangle " + (tile + 1)
              : ""}
        </strong>
        <button className="primary" onClick={() => save(f)}>
          <Check />
          Done
        </button>
      </div>
      <canvas
        ref={canvas}
        id="detailPhoto"
        tabIndex={0}
        aria-label="Drag to pan. Pinch or scroll to zoom. Twist to rotate."
        {...handlers}
      />
      <div className="editPanel">
        <div className="editActions">
          <button title="Rotate left" onClick={() => adjust(f.r - f.flip, f.zoom)}>
            <RotateCcw />
          </button>
          <button title="Rotate right" onClick={() => adjust(f.r + f.flip, f.zoom)}>
            <RotateCw />
          </button>
          <button title="Flip horizontally" onClick={() => edit({ flip: -f.flip, x: -f.x })}>
            <FlipHorizontal2 />
          </button>
          <button onClick={() => edit(reset)}>
            <RefreshCcw /> Reset
          </button>
        </div>
        <label>
          Rotate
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
          <output>{f.zoom}%</output>
        </label>
      </div>
    </dialog>
  );
}
