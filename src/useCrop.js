import { useEffect, useRef } from "react";

const limit = (value, max) => Math.min(max, Math.max(100, Math.round(value)));
function center(points) {
  const [a, b] = points.values();
  if (!b) return { ...a, span: 0 };
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    angle: Math.atan2(b.y - a.y, b.x - a.x),
    span: Math.hypot(a.x - b.x, a.y - b.y),
  };
}
// The point under a finger (or the midpoint between two fingers) stays
// anchored when magnification changes. Units are hexagon radii.
function transform(face, from, to, requested, max) {
  const zoom = limit(requested, max),
    scale = zoom / face.zoom;
  return { zoom, x: to.x + (face.x - from.x) * scale, y: to.y + (face.y - from.y) * scale };
}
function position(e) {
  const rect = e.currentTarget.getBoundingClientRect();
  return {
    x: (2 * (e.clientX - rect.x) - rect.width) / rect.width,
    y: (2 * (e.clientY - rect.y) - rect.height) / rect.width,
  };
}
export function useCrop(face, edit, enabled, centerPoint, select, max, detail) {
  const locate = detail?.position ?? position;
  const id = detail ? "detailPhoto" : "hex";
  const points = useRef(new Map()),
    origin = useRef(null),
    group = useRef(null),
    wheel = useRef({});
  useEffect(() => {
    const pointers = points.current;
    pointers.clear();
    if (!enabled) return;
    const canvas = document.getElementById(id);
    function zoom(e) {
      if (e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      const pos = current.current.locate(e);
      const { face, edit, centerPoint } = current.current;
      pos.x -= centerPoint.x;
      pos.y -= centerPoint.y;
      if (!wheel.current.time || e.timeStamp - wheel.current.time > 350) wheel.current = {};
      wheel.current.time = e.timeStamp;
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      edit(transform(face, pos, pos, face.zoom * Math.exp(-delta * 0.002), max), wheel.current);
    }
    canvas.addEventListener("wheel", zoom, { passive: false });
    return () => canvas.removeEventListener("wheel", zoom);
  }, [enabled, max, id]);
  // Wheel events use the latest crop without resetting a live pointer gesture.
  const current = useRef();
  current.current = { face, edit, centerPoint, locate };
  function release(e) {
    if (points.current.delete(e.pointerId)) origin.current = null;
  }
  return {
    onPointerDown(e) {
      if (e.button !== 0 || points.current.size >= 2) return;
      if (!points.current.size) {
        group.current = {};
        select(locate(e));
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      points.current.set(e.pointerId, locate(e));
      origin.current = null;
    },
    onLostPointerCapture: release,
    onPointerCancel: release,
    onPointerUp: release,
    onPointerMove(e) {
      const map = points.current;
      if (!map.has(e.pointerId)) return;
      // Both fingers can report movement before React renders either one.
      // Measure from a fixed baseline until the pointer count changes.
      origin.current ??= { face, center: center(map) };
      const base = origin.current.face,
        before = { ...origin.current.center };
      map.set(e.pointerId, locate(e));
      const after = center(map);
      for (const p of [before, after]) {
        p.x -= centerPoint.x;
        p.y -= centerPoint.y;
      }
      if (detail && before.span) {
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
      edit(
        transform(
          base,
          before,
          after,
          before.span ? (base.zoom * after.span) / before.span : base.zoom,
          max,
        ),
        group.current,
      );
    },
    onKeyDown(e) {
      if (!e.key.startsWith("Arrow")) return;
      e.preventDefault();
      const step = e.shiftKey ? 0.16 : 0.025;
      edit({
        x: face.x + step * ((e.key === "ArrowRight") - (e.key === "ArrowLeft")),
        y: face.y + step * ((e.key === "ArrowDown") - (e.key === "ArrowUp")),
      });
    },
  };
}
