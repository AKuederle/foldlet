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

function SortableFace({ id, face, i, current, edit, remove, thumbnail, saved, open, reveal }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });
  const drag = useRef(),
    suppress = useRef(false),
    trash = useRef();
  const [offset, setOffset] = useState(null);
  const expanded = open === "actions";
  function swipeStart(e) {
    if (!e.isPrimary || e.button !== 0) return;
    suppress.current = false;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function swipeMove(e) {
    const start = drag.current;
    if (start?.id !== e.pointerId) return;
    const dx = e.clientX - start.x,
      dy = e.clientY - start.y;
    if (!suppress.current && (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy))) return;
    suppress.current = true;
    setOffset(Math.max(-68, Math.min(0, (expanded ? -68 : 0) + dx)));
  }
  function swipeEnd(e) {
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
    if (suppress.current)
      reveal((expanded ? -68 : 0) + e.clientX - start.x < -34 ? "actions" : null);
    cancelSwipe();
  }
  function cancelSwipe() {
    drag.current = null;
    setOffset(null);
  }
  const count = face.tiles.filter((t) => !t.empty).length;
  const title =
    members(face, 0).length === 6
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
      {open === "confirm" ? (
        <div className="confirmFace" role="group" aria-label={"Delete face " + (i + 1) + "?"}>
          <span>Delete face {i + 1}?</span>
          <button
            autoFocus
            onClick={() => {
              reveal("actions");
              requestAnimationFrame(() => trash.current?.focus());
            }}
          >
            Cancel
          </button>
          <button className="danger" onClick={remove}>
            Delete
          </button>
        </div>
      ) : (
        <>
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
              aria-label={"Reorder face " + (i + 1)}
              tabIndex={expanded ? -1 : 0}
              className="grip"
            >
              <GripVertical />
            </button>
            <button
              className="faceEdit"
              aria-label={"Edit face " + (i + 1)}
              onPointerDown={swipeStart}
              onPointerMove={swipeMove}
              onPointerUp={swipeEnd}
              onPointerCancel={cancelSwipe}
              onClick={(e) => {
                if (e.detail && suppress.current) return;
                if (expanded) reveal(null);
                else edit();
              }}
            >
              {thumbnail}
              <span>
                Face {i + 1}
                <small>{title}</small>
              </span>
              {current && <Check />}
            </button>
            <button
              className="faceMore"
              aria-label={"Actions for face " + (i + 1)}
              aria-expanded={expanded}
              onClick={() => reveal(expanded ? null : "actions")}
            >
              <Ellipsis />
            </button>
          </div>
          <button
            ref={trash}
            className="removeFace"
            aria-label={"Delete face " + (i + 1)}
            disabled={!expanded}
            onClick={() => reveal("confirm")}
          >
            <Trash2 />
          </button>
        </>
      )}
    </div>
  );
}

export function FaceOrder({ faces, n, index, move, add, edit, remove, thumbnail }) {
  const [action, setAction] = useState(null);
  const list = useRef(),
    focus = useRef();
  useLayoutEffect(() => {
    if (focus.current == null) return;
    list.current.querySelectorAll(".faceEdit")[Math.min(focus.current, faces.length - 1)]?.focus();
    focus.current = null;
  }, [faces]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const keys = useRef(new WeakMap());
  const ids = faces.map((face) => {
    if (!keys.current.has(face)) keys.current.set(face, crypto.randomUUID());
    return keys.current.get(face);
  });
  const position = (target) => {
    const i = ids.indexOf(target.id);
    return "position " + (i + 1) + (i < n ? ", active" : ", inactive");
  };
  const announcements = {
    onDragStart: ({ active }) => "Picked up face " + (ids.indexOf(active.id) + 1),
    onDragOver: ({ over }) => (over ? "Over " + position(over) : "Outside the face list"),
    onDragEnd: ({ over }) => (over ? "Dropped at " + position(over) : "Move canceled"),
    onDragCancel: () => "Move canceled",
  };
  return (
    <div className="faceOrder">
      <p>Drag to reorder. Swipe left to delete. The first {n} faces appear in preview and print.</p>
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
                {i === n && <div className="savedLine">Inactive · still editable</div>}
                <SortableFace
                  id={ids[i]}
                  i={i}
                  face={face}
                  saved={i >= n}
                  current={index === i}
                  edit={() => edit(i)}
                  open={action?.id === ids[i] ? action.kind : null}
                  reveal={(kind) => setAction(kind ? { id: ids[i], kind } : null)}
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
