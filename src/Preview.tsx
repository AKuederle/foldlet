import { faceName, type Point, type Face } from "./domain";
import type { Model, State } from "./model";
import type { Fold } from "./render";
import { useRef, useState, useEffect, useLayoutEffect } from "react";
import { flip, signature, pinch, choices } from "./model";
import { createPreviewRenderer, previewCanvasSize } from "./render";
import { Button } from "@/components/ui/button";
import { FlipVertical2, RefreshCcw, Scan } from "lucide-react";

const DEFAULT_TILT: Point = [-0.24, 0.12];

export function Preview({ model, faces, index }: { model: Model; faces: Face[]; index: number }) {
  const ref = useRef<HTMLCanvasElement>(null),
    drag = useRef<[number, number, number, number] | null>(null),
    frame = useRef(0),
    dragFrame = useRef(0),
    warmTimer = useRef(0),
    rendererRef = useRef<ReturnType<typeof createPreviewRenderer> | null>(null),
    tiltRef = useRef<Point>([...DEFAULT_TILT]),
    animRef = useRef<(Fold & { next: State; after: boolean }) | null>(null),
    latestRef = useRef({ model, faces, state: model.views[index] });

  const [state, set] = useState(model.views[index]),
    [busy, setBusy] = useState(false);

  latestRef.current = { model, faces, state };

  function drawNow() {
    const canvas = ref.current,
      renderer = rendererRef.current;
    if (!canvas || !renderer) return;
    const { model: m, faces: f, state: s } = latestRef.current;
    const anim = animRef.current;
    const active = anim?.after ? anim.next : s;
    renderer.render(m, f, active, tiltRef.current, anim || {});
  }

  function scheduleDraw() {
    if (animRef.current || dragFrame.current) return;
    dragFrame.current = requestAnimationFrame(() => {
      dragFrame.current = 0;
      drawNow();
    });
  }

  function syncCanvasSize(width: number, height: number) {
    const canvas = ref.current;
    if (!canvas) return false;
    const next = previewCanvasSize(width, height, window.devicePixelRatio || 1);
    if (canvas.width === next && canvas.height === next) return false;
    canvas.width = next;
    canvas.height = next;
    return true;
  }

  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    if (!rendererRef.current) rendererRef.current = createPreviewRenderer(canvas);
    const rect = canvas.getBoundingClientRect();
    syncCanvasSize(rect.width, rect.height);
    drawNow();
  }, [model, faces, state]);

  useEffect(() => {
    const canvas = ref.current!;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (syncCanvasSize(width, height)) drawNow();
    });
    observer.observe(canvas);
    function onResize() {
      const rect = canvas.getBoundingClientRect();
      if (syncCanvasSize(rect.width, rect.height)) drawNow();
    }
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      observer.disconnect();
      cancelAnimationFrame(frame.current);
      cancelAnimationFrame(dragFrame.current);
      clearTimeout(warmTimer.current);
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    clearTimeout(warmTimer.current);
    let nextFace = 0;
    const count = model.views.length;
    function warmNext() {
      const renderer = rendererRef.current;
      if (!renderer || nextFace >= count) return;
      if (!animRef.current) {
        renderer.warmFace(latestRef.current.faces, nextFace);
        nextFace++;
      }
      if (nextFace < count) warmTimer.current = window.setTimeout(warmNext, 16);
    }
    warmTimer.current = window.setTimeout(warmNext, 16);
    return () => clearTimeout(warmTimer.current);
  }, [model, faces]);

  const name = (s: State) => faceName(model.ids.get(signature(s))!);

  function run(k: number | null, back = false) {
    if (animRef.current) return;
    const spin = k === null,
      next = spin ? flip(state) : pinch(state, k, back);
    rendererRef.current?.warmState(model, faces, state);
    rendererRef.current?.warmState(model, faces, next);
    if (dragFrame.current) {
      cancelAnimationFrame(dragFrame.current);
      dragFrame.current = 0;
    }
    const start = performance.now(),
      duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : spin ? 600 : 1250;
    setBusy(true);
    function step(t: number) {
      const u = Math.min(1, (t - start) / duration),
        p = (1 - Math.cos(u * Math.PI)) / 2,
        after = p > 0.5;
      if (u >= 1) {
        animRef.current = null;
        frame.current = 0;
        set(next);
        setBusy(false);
        return;
      }
      animRef.current = {
        next,
        after,
        spin: spin ? (after ? p - 1 : p) * Math.PI : 0,
        k: back && k !== null ? 1 - k : k,
        back: after ? !back : back,
        amount: spin ? 0 : 2 * Math.min(p, 1 - p),
      };
      drawNow();
      frame.current = requestAnimationFrame(step);
    }
    animRef.current = { next, after: false };
    frame.current = requestAnimationFrame(step);
  }

  return (
    <div className="preview">
      <div className="status3">
        {name(state)} up · {name(flip(state))} underneath
      </div>
      <canvas
        ref={ref}
        width="1200"
        height="1200"
        aria-label="Drag to tilt the folded model"
        onPointerDown={(e) => {
          drag.current = [e.clientX, e.clientY, ...tiltRef.current];
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const [x, y, a, b] = drag.current;
          tiltRef.current = [
            Math.max(-1.3, Math.min(1.3, a + (e.clientY - y) * 0.009)),
            Math.max(-1.3, Math.min(1.3, b + (e.clientX - x) * 0.009)),
          ];
          scheduleDraw();
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onLostPointerCapture={() => (drag.current = null)}
      />
      <div className="controls">
        <button
          className="glass recenter"
          title="Recenter view"
          onClick={() => {
            tiltRef.current = [...DEFAULT_TILT];
            scheduleDraw();
          }}
        >
          <Scan />
        </button>
        {choices(state).map((k) => (
          <div key={k} className="foldrow">
            {[false, true].map((b) => (
              <Button variant="outline" key={String(b)} disabled={busy} onClick={() => run(k, b)}>
                {b ? "Fold back" : "Fold forward"}{" "}
                <span>{k === Number(b) ? "2·4·6" : "1·3·5"}</span>
              </Button>
            ))}
          </div>
        ))}
        <div className="foldrow">
          <Button disabled={busy} onClick={() => run(null)}>
            <FlipVertical2 />
            Flip over
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              tiltRef.current = [...DEFAULT_TILT];
              const initial = model.views[index];
              if (state === initial) drawNow();
              else set(initial);
            }}
          >
            <RefreshCcw />
            Reset
          </Button>
        </div>
      </div>
    </div>
  );
}
