import type { Project, Face } from "./domain";
import { createHistory } from "./history";
import { recoverFaces, recoverLibrary, type RepairedPhoto } from "./projects";
import { useEffect, useRef } from "react";

export function useHistory(
  project: Project,
  change: (patch: Partial<Project>) => void,
  enabled: boolean,
  onMove: (faces: Face[]) => void,
) {
  const history = useRef<{ id: string; edits: ReturnType<typeof createHistory> }>(null);
  if (history.current?.id !== project.id)
    history.current = { id: project.id, edits: createHistory() };
  const h = history.current.edits;
  function record(patch: Partial<Project>, toastId?: string | number) {
    h.record(project, toastId);
    change(patch);
  }
  function move(direction: "undo" | "redo") {
    const previous = h[direction](project);
    if (!previous) return;
    onMove(previous.faces);
    change(previous);
  }
  const undo = () => move("undo"),
    redo = () => move("redo");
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
    h.recover(repairs);
    change({
      library: recoverLibrary(project.library, repairs),
      faces: recoverFaces(project.faces, repairs),
    });
  }
  return {
    undoToast: h.undoToast,
    forget: h.forget,
    recover,
    record,
    undo,
    redo,
    canUndo: h.canUndo,
    canRedo: h.canRedo,
  };
}
