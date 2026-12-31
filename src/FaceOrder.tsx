import * as S from "effect/Schema";
import { faceLetter, faceName, variant, type Face, type Variant } from "./domain";
import type { UniqueIdentifier, Announcements } from "@dnd-kit/core";
import { useRef, useState, useLayoutEffect } from "react";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Plus, Check, Ellipsis, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { members } from "./triangles";

function SortableFace({
  id,
  face,
  i,
  current,
  edit,
  remove,
  thumbnail,
  saved,
  expanded,
  reveal,
}: {
  id: UniqueIdentifier;
  face: Face;
  i: number;
  current: boolean;
  edit: () => void;
  remove: () => void;
  thumbnail: React.ReactNode;
  saved: boolean;
  expanded: boolean;
  reveal: (expand: boolean) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });
  const drag = useRef<{ id: number; x: number; y: number } | null>(null),
    suppress = useRef(false),
    trash = useRef<HTMLButtonElement>(null);
  // Browsers may suppress click after a swipe, or retarget it to the
  // next row when the tapped one disappears. Handle a stationary tap once.
  useLayoutEffect(() => {
    if (!expanded) return;
    const button = trash.current!;
    let start: Touch | null;
    function begin(e: TouchEvent) {
      start = e.touches.length === 1 ? e.touches[0] : null;
    }
    function cancel() {
      start = null;
    }
    function track(e: TouchEvent) {
      if (!start) return;
      const t = e.touches[0];
      if (
        e.touches.length !== 1 ||
        Math.hypot(t.clientX - start.clientX, t.clientY - start.clientY) >= 10
      )
        cancel();
    }
    function finish(e: TouchEvent) {
      if (!e.cancelable) return;
      e.preventDefault();
      const end = e.changedTouches[0];
      if (
        start &&
        end.identifier === start.identifier &&
        Math.hypot(end.clientX - start.clientX, end.clientY - start.clientY) < 10 &&
        button.contains(document.elementFromPoint(end.clientX, end.clientY))
      )
        button.click();
      start = null;
    }
    button.addEventListener("touchstart", begin, { passive: true });
    button.addEventListener("touchmove", track, { passive: true });
    button.addEventListener("touchcancel", cancel);
    button.addEventListener("touchend", finish, { passive: false });
    return () => {
      button.removeEventListener("touchstart", begin);
      button.removeEventListener("touchmove", track);
      button.removeEventListener("touchcancel", cancel);
      button.removeEventListener("touchend", finish);
    };
  }, [expanded]);
  const [offset, setOffset] = useState<number | null>(null);

  function swipeStart(e: React.PointerEvent) {
    if (!e.isPrimary || e.button !== 0) return;
    suppress.current = false;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function swipeMove(e: React.PointerEvent) {
    const start = drag.current;
    if (start?.id !== e.pointerId) return;
    const dx = e.clientX - start.x,
      dy = e.clientY - start.y;
    if (!suppress.current && (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy))) return;
    suppress.current = true;
    setOffset(Math.max(-68, Math.min(0, (expanded ? -68 : 0) + dx)));
  }
  function swipeEnd(e: React.PointerEvent) {
    const start = drag.current;
    if (start?.id !== e.pointerId) return;
    if (
      !suppress.current &&
      !e.currentTarget.contains(document.elementFromPoint(e.clientX, e.clientY))
    ) {
      suppress.current = true;
      cancelSwipe();
      return;
    }
    if (suppress.current) reveal((expanded ? -68 : 0) + e.clientX - start.x < -34);
    cancelSwipe();
  }
  function cancelSwipe() {
    drag.current = null;
    setOffset(null);
  }
  const count = face.tiles.filter((t) => !t.empty).length;
  const title =
    !face.tiles[0].empty && members(face, 0).length === 6
      ? face.tiles[0].name
      : count
        ? count + " of 6 filled"
        : "Empty face";
  return (
    <div
      ref={setNodeRef}
      className={"sortFace" + (isDragging ? " moving" : "") + (saved ? " saved" : "")}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      data-current={current}
    >
      <div
        className="swipeFront"
        style={{
          transform: "translateX(" + (offset ?? (expanded ? -68 : 0)) + "px)",
          transition: offset == null ? undefined : "none",
        }}
      >
        <button
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={"Reorder face " + faceLetter(i)}
          tabIndex={expanded ? -1 : 0}
          className="grip"
        >
          <GripVertical />
        </button>
        <button
          className="faceEdit"
          aria-current={current ? "true" : undefined}
          aria-label={"Edit face " + faceLetter(i)}
          onPointerDown={swipeStart}
          onPointerMove={swipeMove}
          onPointerUp={swipeEnd}
          onPointerCancel={cancelSwipe}
          onClick={(e) => {
            if (e.detail && suppress.current) return;
            if (expanded) reveal(false);
            else edit();
          }}
        >
          {thumbnail}
          <span>
            {faceName(i)}
            <small>{title}</small>
          </span>
          {current && <Check />}
        </button>
        <button
          className="faceMore"
          aria-label={"Actions for face " + faceLetter(i)}
          title={expanded ? "Hide delete action" : "Show delete action"}
          aria-expanded={expanded}
          onClick={() => reveal(!expanded)}
        >
          <Ellipsis />
        </button>
      </div>
      <button
        className="removeFace"
        aria-label={"Delete face " + faceLetter(i)}
        hidden={!expanded && !offset}
        disabled={!expanded}
        ref={trash}
        onClick={remove}
      >
        <Trash2 />
      </button>
    </div>
  );
}

export function FaceOrder({
  faces,
  n,
  setVariant,
  index,
  move,
  add,
  edit,
  remove,
  thumbnail,
}: {
  faces: Face[];
  n: Variant;
  setVariant: (n: Variant) => void;
  index: number;
  move: (i: number, j: number) => void;
  add: () => void;
  edit: (i: number) => void;
  remove: (i: number) => void;
  thumbnail: (face: Face) => React.ReactNode;
}) {
  const [action, setAction] = useState<UniqueIdentifier | null>(null);
  const list = useRef<HTMLDivElement>(null),
    focus = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (focus.current == null) return;
    list
      .current!.querySelectorAll<HTMLButtonElement>(".faceEdit")
      [Math.min(focus.current, faces.length - 1)]?.focus();
    focus.current = null;
  }, [faces]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const keys = useRef(new WeakMap<Face, UniqueIdentifier>());
  const ids = faces.map((face) => {
    if (!keys.current.has(face)) keys.current.set(face, crypto.randomUUID());
    return keys.current.get(face)!;
  });
  const position = (target: { id: UniqueIdentifier }) => {
    const i = ids.indexOf(target.id);
    return "position " + (i + 1) + (i < n ? ", active" : ", inactive");
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) => "Picked up face " + faceLetter(ids.indexOf(active.id)),
    onDragOver: ({ over }) => (over ? "Over " + position(over) : "Outside the face list"),
    onDragEnd: ({ over }) => (over ? "Dropped at " + position(over) : "Move canceled"),
    onDragCancel: () => "Move canceled",
  };
  return (
    <div className="faceOrder">
      <select
        aria-label="Flexagon variant"
        value={n}
        onChange={(e) => {
          setAction(null);
          setVariant(S.decodeUnknownSync(variant)(Number(e.target.value)));
        }}
      >
        {[3, 4, 6].map((k, i) => (
          <option key={k} value={k}>
            {["Tri", "Tetra", "Hexa"][i]}-hexaflexagon · {k} faces
          </option>
        ))}
      </select>
      <p>Drag to reorder or swipe left to delete.</p>
      <div className="faceScroll" ref={list}>
        <DndContext
          accessibility={{ announcements }}
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={() => setAction(null)}
          onDragEnd={({ active, over }) => {
            if (over && active.id !== over.id) move(ids.indexOf(active.id), ids.indexOf(over.id));
          }}
        >
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            {faces.map((face, i) => (
              <div key={ids[i]}>
                {i === n && (
                  <div className="savedLine">Inactive · excluded from preview and print</div>
                )}
                <SortableFace
                  id={ids[i]}
                  i={i}
                  face={face}
                  saved={i >= n}
                  current={index === i}
                  edit={() => edit(i)}
                  expanded={action === ids[i]}
                  reveal={(show) => setAction(show ? ids[i] : null)}
                  remove={() => {
                    focus.current = i;
                    setAction(null);
                    remove(i);
                  }}
                  thumbnail={thumbnail(face)}
                />
              </div>
            ))}
          </SortableContext>
        </DndContext>
      </div>
      <div className="faceTools">
        <Button
          onClick={() => {
            setAction(null);
            add();
          }}
          className="primary"
        >
          <Plus />
          Add face
        </Button>
      </div>
    </div>
  );
}
