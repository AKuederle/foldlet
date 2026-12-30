import { useRef, useState } from "react";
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
import { GripVertical, Plus, Check, Eraser, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { members } from "./triangles";

function SortableFace({ id, face, i, current, edit, remove, thumbnail, saved }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });
  const [confirm, ask] = useState(false);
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
      {confirm ? (
        <div className="confirmFace">
          <span>Delete face {i + 1}?</span>
          <button onClick={() => ask(false)}>Cancel</button>
          <button className="danger" onClick={remove}>
            Delete
          </button>
        </div>
      ) : (
        <>
          <button
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={"Reorder face " + (i + 1)}
            className="grip"
          >
            <GripVertical />
          </button>
          <button onClick={edit} className="faceEdit" aria-label={"Edit face " + (i + 1)}>
            {thumbnail}
            <span>
              Face {i + 1}
              <small>{title}</small>
            </span>
            {current && <Check />}
          </button>
          <button
            className="removeFace"
            aria-label={"Delete face " + (i + 1)}
            onClick={() => ask(true)}
          >
            <Trash2 />
          </button>
        </>
      )}
    </div>
  );
}

export function FaceOrder({ faces, n, index, move, add, edit, remove, clear, thumbnail }) {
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
      <p>Drag to reorder. Only the first {n} faces appear in preview and print.</p>
      <div className="faceScroll">
        <DndContext
          accessibility={{ announcements }}
          sensors={sensors}
          collisionDetection={closestCenter}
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
                  remove={() => remove(i)}
                  thumbnail={thumbnail(face)}
                />
              </div>
            ))}
          </SortableContext>
        </DndContext>
      </div>
      <div className="faceTools">
        <Button onClick={add} className="primary">
          <Plus />
          Add face
        </Button>
        <button onClick={clear} title={"Clear face " + (index + 1)} aria-label="Clear face">
          <Eraser />
          Clear face {index + 1}
        </button>
      </div>
    </div>
  );
}
