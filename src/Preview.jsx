import { useRef, useState, useEffect, useLayoutEffect } from "react";
import { flip, signature, pinch, choices, top, key } from "./model";
import { render3d } from "./render";
import { Button } from "@/components/ui/button";
import { FlipVertical2, Undo2 } from "lucide-react";
export function Preview({ model, faces }) {
  const ref = useRef(),
    drag = useRef(),
    frame = useRef();
  const [state, set] = useState(model.initial),
    [tilt, rotate] = useState([-0.24, 0.12]),
    [anim, update] = useState(null);
  const active = anim?.after ? anim.next : state;
  useLayoutEffect(() => render3d(ref.current, model, faces, active, tilt, anim || {}));
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const number = (s) => model.ids.get(signature(s)) + 1;
  function run(k, back) {
    const spin = k === null,
      next = spin ? flip(state) : pinch(state, k, back);
    const start = performance.now(),
      duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : spin ? 600 : 1250;
    function step(t) {
      const u = Math.min(1, (t - start) / duration),
        p = (1 - Math.cos(u * Math.PI)) / 2,
        after = p > 0.5;
      if (u >= 1) {
        set(next);
        update(null);
        return;
      }
      update({
        next,
        after,
        spin: spin ? (after ? p - 1 : p) * Math.PI : 0,
        k: back ? 1 - k : k,
        back: after ? !back : back,
        amount: spin ? 0 : 2 * Math.min(p, 1 - p),
      });
      frame.current = requestAnimationFrame(step);
    }
    step(start);
  }
  return (
    <div className="preview">
      <div className="status3">
        Face {number(state)} up · Face {number(flip(state))} underneath
      </div>
      <canvas
        ref={ref}
        width="1200"
        height="1200"
        aria-label="Drag to tilt the folded model"
        onPointerDown={(e) => {
          drag.current = [e.clientX, e.clientY, ...tilt];
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (drag.current) {
            const [x, y, a, b] = drag.current;
            rotate(
              [a + (e.clientY - y) * 0.009, b + (e.clientX - x) * 0.009].map((v) =>
                Math.max(-1.3, Math.min(1.3, v)),
              ),
            );
          }
        }}
        onLostPointerCapture={() => (drag.current = null)}
      />
      <div className="controls">
        {choices(state).map((k) => (
          <div key={k} className="foldrow">
            <span>Corners {k === 0 ? "2 · 4 · 6" : "1 · 3 · 5"}</span>
            {[false, true].map((b) => (
              <Button variant="outline" key={String(b)} disabled={!!anim} onClick={() => run(k, b)}>
                {b ? "Fold back" : "Fold forward"} · {number(pinch(state, k, b))}
              </Button>
            ))}
          </div>
        ))}
        <div className="foldrow">
          <Button disabled={!!anim} onClick={() => run(null)}>
            <FlipVertical2 />
            Flip over
          </Button>
          <Button
            variant="ghost"
            disabled={!!anim}
            onClick={() => {
              set(model.initial);
              rotate([-0.24, 0.12]);
            }}
          >
            <Undo2 />
            Reset
          </Button>
        </div>
      </div>
    </div>
  );
}
