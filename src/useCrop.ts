import type { Photo, Position, Crop } from "./domain";
import { useEffect, useRef } from "react";

const limit = (value: number, max: number) => Math.min(max, Math.max(100, Math.round(value)));
function center(points: Map<number, Position>) {
  const [a, b] = points.values();
  if (!b) return { ...a, span: 0, angle: 0 };
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    angle: Math.atan2(b.y - a.y, b.x - a.x),
    span: Math.hypot(a.x - b.x, a.y - b.y),
  };
}
// The point under a finger (or the midpoint between two fingers) stays
// anchored when magnification changes. Units are hexagon radii.
function transform(face: Photo, from: Position, to: Position, requested: number, max: number) {
  const zoom = limit(requested, max),
    scale = zoom / face.zoom;
  return { zoom, x: to.x + (face.x - from.x) * scale, y: to.y + (face.y - from.y) * scale };
}
export function useCrop(
  canvasRef: React.RefObject<HTMLCanvasElement | null>,
  face: Photo,
  edit: (patch: Partial<Crop>) => void,
  max: number,
  detail: {
    position: (e: { clientX: number; clientY: number }) => Position;
    width: (p: Photo) => number;
  },
) {
  const locate = detail.position;
  const points = useRef(new Map<number, Position>()),
    origin = useRef<{ face: Photo; center: ReturnType<typeof center> } | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current!;
    function zoom(e: WheelEvent) {
      if (e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      const pos = current.current.locate(e);
      const { face, edit } = current.current;
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      edit(transform(face, pos, pos, face.zoom * Math.exp(-delta * 0.002), max));
    }
    canvas.addEventListener("wheel", zoom, { passive: false });
    return () => canvas.removeEventListener("wheel", zoom);
  }, [canvasRef, max]);
  // Wheel events use the latest crop without resetting a live pointer gesture.
  const current = useRef({ face, edit, locate });
  current.current = { face, edit, locate };
  function release(e: React.PointerEvent) {
    if (points.current.delete(e.pointerId)) origin.current = null;
  }
  return {
    onPointerDown(e: React.PointerEvent) {
      if (e.button !== 0 || points.current.size >= 2) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      points.current.set(e.pointerId, locate(e));
      origin.current = null;
    },
    onLostPointerCapture: release,
    onPointerCancel: release,
    onPointerUp: release,
    onPointerMove(e: React.PointerEvent) {
      const map = points.current;
      if (!map.has(e.pointerId)) return;
      // Both fingers can report movement before React renders either one.
      // Measure from a fixed baseline until the pointer count changes.
      origin.current ??= { face, center: center(map) };
      const base = origin.current.face,
        before = { ...origin.current.center };
      map.set(e.pointerId, locate(e));
      const after = center(map);
      if (before.span) {
        const delta = after.angle - before.angle;
        const zoom = limit((base.zoom * after.span) / before.span, max);
        const r = base.r + (base.flip * delta * 2) / Math.PI;
        const ratio = detail.width({ ...base, r, zoom }) / detail.width(base);
        const dx = base.x - before.x,
          dy = base.y - before.y;
        edit({
          r,
          zoom,
          x: after.x + ratio * (dx * Math.cos(delta) - dy * Math.sin(delta)),
          y: after.y + ratio * (dx * Math.sin(delta) + dy * Math.cos(delta)),
        });
        return;
      }
      edit(transform(base, before, after, base.zoom, max));
    },
    onKeyDown(e: React.KeyboardEvent) {
      if (!e.key.startsWith("Arrow")) return;
      e.preventDefault();
      const step = e.shiftKey ? 0.16 : 0.025;
      edit({
        x: face.x + step * (Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft")),
        y: face.y + step * (Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp")),
      });
    },
  };
}
