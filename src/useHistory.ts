import type { Project, Face } from "./domain";
type Snapshot = Pick<Project, "faces" | "index"> & { toastId?: string | number };
import { fillFaces } from "./triangles";
import { recoverFaces, recoverLibrary, clearPhotos, type RepairedPhoto } from "./projects";
import { useEffect, useRef } from "react";

// Keep full-resolution images by reference only, in memory for this session.
// Each committed edit is one undo step.
export function useHistory(
  project: Project,
  change: (patch: Partial<Project>) => void,
  enabled: boolean,
  onMove: (faces: Face[]) => void,
) {
  const history = useRef<{ id: string; past: Snapshot[]; future: Snapshot[] }>(null);
  if (history.current?.id !== project.id)
    history.current = { id: project.id, past: [], future: [] };
  const h = history.current;
  function record(patch: Partial<Project>, toastId?: string | number) {
    h.past.push({ toastId, faces: project.faces, index: project.index });
    if (h.past.length > 25) h.past.shift();
    h.future = [];
    change(patch);
  }
  function move(from: Snapshot[], to: Snapshot[]) {
    if (!from.length) return;

    to.push({ faces: project.faces, index: project.index });
    const previous = from.pop()!;
    const faces = fillFaces(previous.faces, project.n);
    onMove(faces);
    change({ faces, index: previous.index });
  }
  const undo = () => move(h.past, h.future),
    redo = () => move(h.future, h.past);
  useEffect(() => {
    if (!enabled) return;
    function key(e: KeyboardEvent) {
      if (
        !(e.ctrlKey || e.metaKey) ||
        e.altKey ||
        e.key.toLowerCase() !== "z" ||
        (e.target instanceof HTMLElement &&
          (e.target.isContentEditable || e.target.matches("input, textarea")))
      )
        return;
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  function recover(repairs: Map<string, RepairedPhoto>) {
    for (const entry of [...h.past, ...h.future]) entry.faces = recoverFaces(entry.faces, repairs);
    change({
      library: recoverLibrary(project.library, repairs),
      faces: recoverFaces(project.faces, repairs),
    });
  }
  function forget(keys: ReadonlySet<string>) {
    for (const entry of [...h.past, ...h.future]) entry.faces = clearPhotos(entry.faces, keys);
  }
  return {
    undoToast: h.past.at(-1)?.toastId,
    forget,
    recover,
    record,
    undo,
    redo,
    canUndo: !!h.past.length,
    canRedo: !!h.future.length,
  };
}
