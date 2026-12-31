import { editable } from "./session";
import { downloadFile } from "./download";
import { six, faceLetter, faceName, schemaVersion } from "./domain";
import type {
  WorkspaceProject,
  Project,
  Face,
  Photo as DecodedPhoto,
  PhotoRef,
  Tile,
  Store,
  Restore,
} from "./domain";
import type { Model } from "./model";
import type { PhotoFolder, Listed } from "./sources";
import type { LibraryItem } from "./Library";
import type { Start } from "./Setup";
import { OutputService } from "./output";
import { runtime } from "./runtime";
import * as Effect from "effect/Effect";
import { ProjectCopies } from "./ProjectCopies";
import { useFolders } from "./Folder";
import { PhotoPicker } from "./PhotoPicker";
import React, { useEffect, useRef, useState, useMemo, useLayoutEffect } from "react";
import { createPortal, flushSync } from "react-dom";
import {
  getRouteApi,
  useBlocker,
  useMatchRoute,
  useParams,
  Navigate,
  useNavigate,
  Link,
  Outlet,
  useMatches,
} from "@tanstack/react-router";
import {
  BookOpen,
  Printer,
  LockKeyhole,
  Box,
  ChevronLeft,
  ChevronRight,
  Download,
  X,
  Plus,
  Folder,
  Undo2,
  Redo2,
  Hexagon,
  Ellipsis,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Library, PhotoActions, usePhotoUpload, reportMissing } from "./Library";
import { useSyncExternalStore } from "react";
import { PhotoEditor } from "./PhotoEditor";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import {
  referenceOf,
  projectPhotos,
  photoKey,
  clearPhotos,
  decode,
  adoptImports,
  discardImports,
  blockedMessage,
  storageBlocked,
  saveState,
  StorageError,
  WorkspaceConflict,
  reset,
  save,
  flushPendingSave,
  retrySave,
  missingKeys,
  matchesHash,
} from "./projects";
import { blankFace, fillFaces, members, reframe, regroup, assign, transfer } from "./triangles";
import { useHistory } from "./useHistory";
import { draw, wedgeAt } from "./render";
import {
  instructions,
  joinDiagram,
  chainDiagrams,
  tileList,
  tileListHint,
  tilePhoto,
  guideLegend,
  legendIcon,
  chainCaptions,
  references,
  adaptation,
} from "./guide";
import { formats, sheet, finishedSize } from "./print";
import { design } from "./model";
import { FaceOrder } from "./FaceOrder";
import { arrayMove } from "@dnd-kit/sortable";
import { Setup } from "./Setup";
import "./style.css";
import "./design-polish.css";
import "./tools-polish.css";
import "./setup.css";
import "./picker.css";

type ViewState = {
  p: Project;
  model: Model;
  desktop: boolean;
  face: Face;
  hover: number | null;
  selection: number[] | null;
  active: number[];
  tileControls: (i?: number) => React.DOMAttributes<HTMLElement>;
  moving: boolean;
  setMoving: (value: boolean) => void;
  f: Tile;
  openEditor: () => void;
  updateFace: (face: Face, remember?: boolean) => void;
  tile: number;
  choose: (ids: number[]) => void;
  setSelection: (ids: number[] | null) => void;
  canGroup: boolean;
  groupSelection: () => void;
  size: ReturnType<typeof finishedSize>;
  change: (patch: Partial<Project>) => void;
  download: () => Promise<void>;
};
const Workspace = React.createContext<ViewState | null>(null);
export function useWorkspace() {
  const context = React.useContext(Workspace);
  if (!context) throw Error("Missing editor");
  return context;
}
export function Opening() {
  const blocked = useSyncExternalStore(storageBlocked.subscribe, storageBlocked.get);
  return (
    <div className="loading" role="status">
      {blocked ? blockedMessage : "Opening fotoflex…"}
    </div>
  );
}

const views = [
  {
    to: "/p/$projectId",
    label: "Design",
    Icon: Hexagon,
    activeOptions: { exact: true, includeSearch: false },
    resetScroll: false,
  },
  {
    to: "/p/$projectId/preview",
    label: "3D preview",
    Icon: Box,
    activeOptions: { exact: true, includeSearch: false },
    resetScroll: false,
  },
  {
    to: "/p/$projectId/print",
    label: "Print",
    Icon: Printer,
    activeOptions: { exact: true, includeSearch: false },
    resetScroll: false,
  },
] as const;
export const Photo = React.memo(function Photo({
  face,
  thumb = false,
  wedge,
  highlight,
  selecting = false,
  width,
  height,
  ...props
}: React.CanvasHTMLAttributes<HTMLCanvasElement> & {
  face: Face | DecodedPhoto;
  thumb?: boolean;
  wedge?: number;
  highlight?: number[];
  selecting?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const canvasWidth = width ?? (thumb ? 144 : 1600);
  const canvasHeight = height ?? (thumb ? 144 : 1386);
  const highlightKey = highlight ? highlight.join(",") : "";
  useLayoutEffect(() => {
    const target =
      !thumb && (highlight != null || selecting) ? { ...face, highlight, selecting } : face;
    draw(ref.current!, target, thumb, wedge);
  }, [face, thumb, wedge, highlightKey, selecting, canvasWidth, canvasHeight]);
  return <canvas ref={ref} width={canvasWidth} height={canvasHeight} {...props} />;
});
export function Page({
  p,
  model,
  guide = false,
  page: controlledPage,
  onPageChange,
}: {
  p: Project;
  model: Model;
  guide?: boolean;
  page?: number;
  onPageChange?: (page: number) => void;
}) {
  const count = finishedSize(p).pages.length;
  const [selected, select] = useState(0);
  const current = controlledPage ?? selected;
  const setPage = onPageChange ?? select;
  const page = Math.max(0, Math.min(current, count - 1));
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const canvas = sheet(p, model, 140, guide, page);
    ref.current!.replaceChildren(canvas);
  }, [p.faces, p.n, p.format, p.diameter, p.printStyle, model, guide, page]);
  return (
    <>
      <div ref={ref} id={guide ? "diagram" : "layout"} />
      {count > 1 && (
        <div className="pagePicker">
          <button aria-label="Previous print" disabled={!page} onClick={() => setPage(page - 1)}>
            <ChevronLeft />
          </button>
          <span aria-live="polite">
            Print {page + 1} of {count}
          </span>
          <button
            aria-label="Next print"
            disabled={page === count - 1}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
    </>
  );
}
function reportSaveError(error: unknown, fallback: string) {
  if (error instanceof WorkspaceConflict) {
    toast.error("Another tab changed this workspace. Changes here are unsaved.", {
      id: "workspace-conflict",
      duration: Infinity,
      action: { label: "Reload", onClick: () => location.reload() },
    });
  } else if (error instanceof StorageError) {
    toast.error(error.message);
  } else {
    toast.error(fallback);
  }
}
function Brand() {
  return (
    <div className="brand">
      <svg width="37" height="40" viewBox="0 0 36 40" aria-hidden="true">
        <path fill="#ff5429" d="M1 10 18 0 35 10 18 20 18 40 1 30Z" />
        <path fill="#ff9567" d="M1 10 18 20 35 10 18 0Z" />
        <path fill="#ff592c" d="M1 10 18 0 18 20Z" />
        <path fill="#c93611" d="M18 20 35 10 35 30 18 40Z" />
        <path fill="#ff7448" d="M18 20 35 30 18 40Z" />
      </svg>{" "}
      fotoflex
    </div>
  );
}
const rootApi = getRouteApi("__root__");
export function App() {
  const session = rootApi.useLoaderData();
  const projects = React.useSyncExternalStore(session.subscribe, session.get);
  const store = session.update;
  const { projectId } = useParams({ strict: false });
  const navigate = useNavigate();
  const links = useFolders();
  const uploads = usePhotoUpload(projects[0], store);
  const [failure, setFailure] = useState<string>();
  const starting = useRef<{
    project: WorkspaceProject;
    files: File[];
    folders: PhotoFolder[];
  } | null>(null);
  function abandonStart() {
    starting.current?.folders.forEach((folder) => folder.disconnect());
    starting.current = null;
  }
  useBlocker({
    enableBeforeUnload: () => uploads.isBusy() || saveState.get().status !== "saved",
    shouldBlockFn: async ({ current, next }) => {
      if (
        !("projectId" in current.params) ||
        ("projectId" in next.params && current.params.projectId === next.params.projectId)
      )
        return false;
      function blockImport() {
        abandonStart();
        toast.info("Wait for photo imports to finish before switching projects.");
        return true;
      }
      if (uploads.isBusy()) return blockImport();
      try {
        await flushPendingSave();
        return uploads.isBusy() && blockImport();
      } catch (error) {
        abandonStart();
        reportSaveError(error, "Save this project before switching.");
        return true;
      }
    },
  });
  useEffect(() => {
    setFailure(undefined);
    if (!projectId || projectId === session.active) return;
    if (starting.current?.project.id !== projectId) abandonStart();
    const pending = starting.current;
    starting.current = null;
    const controller = new AbortController();
    session.open(projectId, controller.signal, pending?.project).then(
      (missing) => {
        if (controller.signal.aborted) {
          pending?.folders.forEach((folder) => folder.disconnect());
          return;
        }
        links.reset(pending?.folders);
        if (pending?.files.length) uploads.upload(pending.files, pending.project);
        missing.forEach(reportMissing);
      },
      (error) => {
        pending?.folders.forEach((folder) => folder.disconnect());
        if (!controller.signal.aborted)
          setFailure(error instanceof Error ? error.message : "Could not open project.");
      },
    );
    return () => controller.abort();
  }, [session, projectId]);

  function start(project: WorkspaceProject, files: File[], folders: PhotoFolder[]) {
    abandonStart();
    starting.current = { project, files, folders };
    void navigate({ to: "/p/$projectId", params: { projectId: project.id }, replace: !projectId });
  }
  async function restore(project: Project, signal: AbortSignal) {
    try {
      await flushPendingSave();
      signal.throwIfAborted();
      await save(project, signal);
    } catch (error) {
      throw Error(
        error instanceof WorkspaceConflict
          ? "Another tab changed the workspace. Reload before opening."
          : error instanceof StorageError
            ? error.message
            : "Could not save this project. Check browser storage.",
      );
    }
    start(project, [], []);
  }
  const destination = useMatchRoute()({
    to: "/p/$projectId",
    pending: true,
    fuzzy: true,
    includeSearch: false,
  });
  // Once the blocker has flushed the outgoing project, a lazy destination
  // can still be loading. Keep undo history if the user cancels the switch.
  const leaving = !!destination && destination.projectId !== projectId;
  const current = projects[0];
  if (projectId) {
    if (failure)
      return (
        <div role="alert">
          {failure} <Link to="/">Projects</Link>
        </div>
      );
    if (session.active !== projectId || !current || !editable(current)) return <Opening />;
    return (
      <Editor
        key={projectId}
        history={session.history}
        leaving={leaving}
        p={current}
        {...{ projects, store, links, uploads, start, restore }}
      />
    );
  }
  if (!current)
    return (
      <div className="welcome">
        <Setup brand={<Brand />} start={start} restore={restore} />
      </div>
    );
  if ("stored" in current && current.stored.schemaVersion !== schemaVersion)
    return (
      <div className="welcome">
        <div className="setup migration">
          <Brand />
          <h1>Open a project</h1>
          <p>
            Choose a project to open. Older projects will be migrated to the new format on this
            device when you open them.
          </p>
          <ProjectList
            projects={projects}
            choose={(next) => navigate({ to: "/p/$projectId", params: { projectId: next.id } })}
          />
        </div>
      </div>
    );
  return <Navigate to="/p/$projectId" params={{ projectId: current.id }} replace />;
}
function Editor({
  history,
  leaving,
  p,
  projects,
  store,
  links,
  uploads,
  start,
  restore,
}: {
  history: Parameters<typeof useHistory>[0];
  leaving: boolean;
  p: Project;
  projects: WorkspaceProject[];
  store: Store;
  links: ReturnType<typeof useFolders>;
  uploads: ReturnType<typeof usePhotoUpload>;
  start: Start;
  restore: Restore;
}) {
  const navigate = useNavigate(),
    view = useMatches({ select: (matches) => matches.at(-1)?.routeId }),
    guide = rootApi.useSearch({ select: (search) => search.guide }),
    printing = view === "/p/$projectId/print";
  const [modal, show] = useState<
      "" | "photo" | "Select photo" | "Project photos" | "Projects" | "New project" | "Face options"
    >(""),
    activeModal = modal || (guide ? "Assembly guide" : ""),
    [moving, setMoving] = useState(false),
    [selection, setSelection] = useState<number[] | null>(null),
    [draft, setDraft] = useState<{
      photo: DecodedPhoto;
      grouping?: boolean;
      copied?: boolean;
      linked?: Listed;
    } | null>(null),
    [targets, setTargets] = useState<number[]>([]),
    [hover, setHover] = useState<number | null>(null);
  const [wide, setWide] = useState(() => matchMedia("(min-width: 961px)").matches);
  useEffect(() => {
    const mq = matchMedia("(min-width: 961px)");
    const update = () => setWide(mq.matches);
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  const desktop = wide && !printing;
  const libraryDrag = useRef<LibraryItem | null>(null);
  const draftImport = useRef<PhotoRef | null>(null),
    hold = useRef<{ x: number; y: number; timer: number } | null>(null),
    suppressTap = useRef(false),
    dialog = useRef<HTMLDialogElement>(null),
    photoDialog = useRef<HTMLDialogElement>(null),
    paper = useRef<HTMLDivElement>(null);
  const { faces, n, index, format } = p,
    face = faces[index],
    tile = face.selected,
    active = members(face, tile),
    region = active.length > 1 ? active : tile,
    f =
      active.length > 1 && face.tiles[tile].img
        ? reframe(face.tiles[tile], tile, active)
        : face.tiles[tile],
    model = useMemo(() => design(n), [n]),
    size = finishedSize(p);
  const change = (patch: Partial<Project>) =>
    store((all) => {
      const current = all[0];
      return current?.id === p.id && editable(current)
        ? [{ ...current, ...patch }, ...all.slice(1)]
        : all;
    });
  const blocked = useSyncExternalStore(storageBlocked.subscribe, storageBlocked.get);
  const saveStatus = useSyncExternalStore(saveState.subscribe, saveState.get);
  useEffect(() => {
    if (!blocked) return;
    const id = toast.info(blockedMessage, { duration: Infinity });
    return () => {
      toast.dismiss(id);
    };
  }, [blocked]);
  useEffect(() => {
    if (saveStatus.status === "saved") {
      toast.dismiss("workspace-conflict");
      toast.dismiss("workspace-save-error");
    } else if (saveStatus.status === "conflict") {
      toast.dismiss("workspace-save-error");
      toast.error("Another tab changed this workspace. Changes here are unsaved.", {
        id: "workspace-conflict",
        duration: Infinity,
        action: { label: "Reload", onClick: () => location.reload() },
      });
    } else if (saveStatus.status === "error") {
      toast.error(saveStatus.message, {
        id: "workspace-save-error",
        duration: Infinity,
        action: {
          label: "Retry",
          onClick: (event) => {
            event.preventDefault();
            void retrySave().catch(() => {});
          },
        },
      });
    }
  }, [saveStatus]);
  const restoredFocus = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (restoredFocus.current != null) return;
    const row = document.querySelector(".row.selected");
    if (!row) return;
    const list = row.parentElement!;
    const box = row.getBoundingClientRect(),
      view = list.getBoundingClientRect();
    if (box.right > view.right || box.left < view.left) list.scrollLeft += box.left - view.left - 6;
    if (box.bottom > view.bottom || box.top < view.top) list.scrollTop += box.top - view.top - 6;
  }, [index, printing, p.id, faces.length]);

  useLayoutEffect(() => {
    if (restoredFocus.current == null) return;
    const index = restoredFocus.current;
    const row = document.querySelectorAll("#rows .row")[index];
    row?.querySelector("button")?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest", inline: "nearest" });
    restoredFocus.current = null;
  }, [faces]);
  const { forget, recover, record, undo, redo, canUndo, canRedo, undoToast } = useHistory(
    history,
    p,
    change,
    !leaving && !printing && !activeModal,
    (restored) => {
      setSelection(null);
      const row = document.activeElement?.closest("#rows .row");
      if (!row) return;
      const list = row.parentElement!;
      const pos = Array.from(list.children).indexOf(row);
      const next = restored.findIndex((f) => f.tiles === faces[pos].tiles);
      restoredFocus.current = next >= 0 ? next : Math.min(pos, restored.length - 1);
    },
  );
  useEffect(() => {
    if (uploads.repairs) {
      recover(uploads.repairs);
      uploads.setRepairs(null);
    }
  }, [uploads.repairs]);
  const actions = { ...uploads, manage: () => show("Project photos") };
  const [deleting, setDeleting] = useState(false);
  async function removePhotos(items: PhotoRef[]) {
    const keys = new Set(items.map(photoKey));
    setDeleting(true);
    const withoutPhoto = (all: WorkspaceProject[]) =>
      all.map((project) =>
        project.id === p.id && editable(project)
          ? {
              ...project,
              faces: clearPhotos(project.faces, keys),
              library: project.library.filter((t) => !keys.has(photoKey(t))),
            }
          : project,
      );
    try {
      await save(withoutPhoto(projects)[0]);
    } catch (error) {
      reportSaveError(error, "Could not save this change.");
      return false;
    } finally {
      setDeleting(false);
    }
    for (const folder of links.folders)
      for (const entry of folder.photos)
        if (entry.savedId && keys.has(entry.savedId)) delete entry.savedId;
    await discardImports(items);
    forget(keys);
    store(withoutPhoto);
    return true;
  }
  function updateFace(updated: Face, remember = true) {
    const patch = { faces: faces.with(index, updated) };
    if (remember) record(patch);
    else change(patch);
  }
  useEffect(() => {
    if (!moving && !selection) return;
    function cancel(e: KeyboardEvent) {
      if (e.key === "Escape" && !activeModal) {
        setMoving(false);
        setSelection(null);
      }
    }
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [moving, selection, activeModal]);
  useEffect(() => {
    setMoving(false);
    setHover(null);
  }, [view, n, index, p.id, activeModal]);
  function selectTile(i: number) {
    setMoving(false);
    if (i !== tile) updateFace({ ...face, selected: i }, false);
  }
  useEffect(() => {
    setSelection(null);
  }, [view]);
  useEffect(() => {
    setSelection(null);
    cancelDraft();
    show((value) => (value === "photo" || value === "Select photo" ? "" : value));
    setTargets((prev) => (prev.length ? [] : prev));
  }, [index, p.id, faces.length]);
  function cancelDraft() {
    const imported = draftImport.current;
    draftImport.current = null;
    if (imported)
      discardImports([imported]).catch(() => toast.error("Could not remove the temporary photo."));
    setDraft(null);
  }
  function choose(indices: number[]) {
    setTargets(indices);
    show("Select photo");
  }
  const groupSource = selection?.find((i) => face.tiles[i].img);
  const canGroup =
    selection !== null &&
    selection.length > 1 &&
    groupSource != null &&
    !selection.some((i) => face.tiles[i].unavailable) &&
    (members(face, groupSource).length !== selection.length ||
      selection.some((i) => face.tiles[i].group !== face.tiles[groupSource].group));
  function groupSelection() {
    if (!selection || groupSource == null) return;
    const ids = [groupSource, ...selection.filter((i) => i !== groupSource)];
    const result = regroup(face, ids);
    if (result.face) {
      updateFace(result.face);
      setSelection(null);
      return;
    }
    setTargets(ids);
    setDraft({ photo: result.preview, grouping: true });
    show("photo");
  }
  function tap(i: number) {
    if (i == null) return;
    if (selection) {
      setSelection(selection.includes(i) ? selection.filter((j) => j !== i) : [...selection, i]);
    } else {
      selectTile(i);
      if (!desktop && face.tiles[i].empty) choose([i]);
    }
  }
  const maxZoom = Math.max(active.length === 1 ? 700 : 350, Math.ceil(f.empty ? 100 : f.zoom));
  function openEditor() {
    if (f.empty) choose([tile]);
    else show("photo");
  }
  function cancelHold() {
    clearTimeout(hold.current?.timer);
    hold.current = null;
  }
  useEffect(() => cancelHold, [view, activeModal, index, p.id]);
  function tileControls(i?: number): React.DOMAttributes<HTMLElement> {
    return {
      ...desktopEvents(i),
      onContextMenu: (e) => e.preventDefault(),
      onPointerDown(e) {
        suppressTap.current = false;
        if (hold.current || !e.isPrimary || e.button !== 0) {
          cancelHold();
          suppressTap.current = true;
          return;
        }
        const target = i ?? tileAt(e);
        if (target == null) return;
        hold.current = {
          x: e.clientX,
          y: e.clientY,
          timer: window.setTimeout(() => {
            cancelHold();
            suppressTap.current = true;
            if (!selection) setSelection([target]);
          }, 480),
        };
      },
      onPointerMove(e) {
        const h = hold.current;
        if (h && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 7) {
          suppressTap.current = true;
          cancelHold();
        }
      },
      onPointerUp: cancelHold,
      onPointerCancel: cancelHold,
      onPointerLeave: cancelHold,
      onClick(e) {
        if (e.detail && suppressTap.current) return;
        const target = i ?? tileAt(e);
        if (target == null) return;
        if (!selection && e.shiftKey) setSelection([target]);
        else tap(target);
      },
    };
  }
  function tileAt(e: { clientX: number; clientY: number }) {
    const target = document.elementFromPoint(e.clientX, e.clientY);
    const button = target?.closest<HTMLElement>("[data-tile]");
    if (button) return Number(button.dataset.tile);
    if (target?.id === "hex") {
      const rect = target.getBoundingClientRect();
      return wedgeAt({
        x: e.clientX - rect.x - rect.width / 2,
        y: e.clientY - rect.y - rect.height / 2,
      });
    }
    return null;
  }
  const [lifetime] = useState(() => new AbortController());
  useLayoutEffect(
    () => () => {
      lifetime.abort();
      if (draftImport.current) void discardImports([draftImport.current]);
      draftImport.current = null;
    },
    [lifetime],
  );
  const actionsNow = { p, leaving, record, modal: activeModal, undo, cancelDraft, view, undoToast };
  const latest = useRef(actionsNow);
  latest.current = actionsNow;
  // Native modal dialogs make every element outside them inert. Move the
  // shared toast host without remounting Sonner or losing pending actions.
  const [toastHost] = useState(() => document.createElement("div"));
  useLayoutEffect(() => {
    const target = photoDialog.current ?? (activeModal ? dialog.current : document.body);
    toastHost.style.position = "fixed";
    target!.appendChild(toastHost);
    return () => toastHost.remove();
  }, [activeModal, toastHost]);
  useEffect(() => {
    if (activeModal && activeModal !== "photo") {
      if (!dialog.current!.open) dialog.current!.showModal();
    } else dialog.current?.close();
  }, [activeModal]);
  useEffect(() => {
    if (activeModal === "Face options" && !document.activeElement?.closest(".faceScroll"))
      dialog.current!.querySelector("[data-current=true]")?.scrollIntoView({ block: "nearest" });
  }, [activeModal, faces.length]);
  useEffect(() => {
    function prepare() {
      const [, w, h] = formats[format];
      const style = document.createElement("style");
      if (!size.fits) {
        paper.current!.replaceChildren();
        return;
      }
      style.textContent = `@page{size:${w}mm ${h}mm;margin:0} @media print{#paper section{height:${h - 0.5}mm;overflow:hidden;break-after:page}#paper section:last-child{break-after:auto}#paper img{width:${w}mm;height:${h}mm}}`;
      // A raster image avoids Chromium rounding the vector canvas scale during print.
      const prints = size.pages.map((_, page) => {
        const container = document.createElement("section");
        const image = new Image();
        image.src = sheet(p, model, 300, false, page).toDataURL();
        container.append(image);
        return container;
      });
      paper.current!.replaceChildren(style, ...prints);
    }
    function clear() {
      paper.current!.replaceChildren();
    }
    window.addEventListener("beforeprint", prepare);
    window.addEventListener("afterprint", clear);
    return () => {
      window.removeEventListener("beforeprint", prepare);
      window.removeEventListener("afterprint", clear);
    };
  }, [p, model]);
  useEffect(() => {
    if (undoToast != null)
      return () => {
        toast.dismiss(undoToast);
      };
  }, [undoToast]);

  function closeModal() {
    if (modal) show("");
    else if (guide)
      navigate({ to: ".", search: (prev) => ({ ...prev, guide: false }), resetScroll: false });
  }
  function showDesign() {
    if (view !== "/p/$projectId/") navigate({ to: "/p/$projectId", params: { projectId: p.id } });
    if (matchMedia("(max-width:680px)").matches) window.scrollTo(0, 0);
  }
  function commitImport(start: number, updated: Face) {
    if (lifetime.signal.aborted) return false;
    const { p: current, record, modal } = latest.current;
    if (
      modal ||
      current.id !== p.id ||
      (start >= current.n && start < n) ||
      current.faces[start]?.tiles !== faces[start].tiles
    ) {
      toast.error("The destination changed. Select a face and try again.");
      return false;
    }
    // Another decode can finish in this same tick. Publish the project and
    // undo snapshot before that import reads latest.current.
    const switched = current.index !== index;
    flushSync(() => {
      record({
        faces: current.faces.with(start, updated),
        index: switched ? current.index : start,
      });
      if (!switched) setSelection(null);
    });
    return true;
  }
  async function add(files: ArrayLike<File>, start = index) {
    const list = Array.from(files);
    if (!list.length) return;
    const picked = start === index ? selection : null;
    if (picked?.length === 0) return toast.error("Select a triangle first.");
    const destination = faces[start];
    const firstTile = list.length >= 6 ? 0 : destination.selected;
    const limit = picked?.length ?? 6;
    try {
      const result: DecodedPhoto[] = [];
      const created: DecodedPhoto[] = [];
      const claimed: DecodedPhoto[] = [];
      try {
        for (const file of list.slice(0, limit)) {
          const imported = await uploads.load(
            () => [...latest.current.p.library, ...created],
            file.name,
            file,
            p.id,
            lifetime.signal,
          );
          result.push(imported.photo);
          if (imported.created) created.push(imported.photo);
          if (imported.claimed) claimed.push(imported.photo);
        }
      } catch {
        await discardImports(claimed);
        if (lifetime.signal.aborted) return;
        return toast.error("Could not import these photos. Check file formats and storage.");
      }
      let updated;
      if (list.length === 1) {
        updated = assign(destination, picked ?? members(destination, firstTile), result[0]);
      } else {
        const tiles = six(destination.tiles.slice());
        result.forEach((v, i) => (tiles[picked?.[i] ?? (firstTile + i) % 6] = v));
        updated = { tiles, selected: picked?.[0] ?? firstTile };
      }
      if (!commitImport(start, updated)) {
        await discardImports(claimed);
        return;
      }
      adoptImports(claimed);
      toast.success(
        "Updated " +
          result.length +
          " photo" +
          (result.length > 1 ? "s" : "") +
          (list.length > limit ? " · first " + limit + " files used" : ""),
      );
      if (latest.current.view === view) showDesign();
    } catch {
      toast.error("Could not save the image. Check the file format and browser storage.");
    }
  }
  const [opening, setOpening] = useState(false);
  const requestPhoto = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    if (modal !== "Select photo") return;
    setOpening(false);
    return () => requestPhoto.current?.abort();
  }, [modal]);
  async function resolvePhoto(
    item: File | LibraryItem | { file: File; name: string },
    signal?: AbortSignal,
  ) {
    if (item instanceof File)
      return uploads.load(() => latest.current.p.library, item.name, item, p.id, signal);
    if ("source" in item) {
      const linked = item;
      signal = signal ? AbortSignal.any([signal, linked.source.signal]) : linked.source.signal;
      signal.throwIfAborted();
      const saved = projectPhotos(p).find(
        (ref) => photoKey(ref) === linked.savedId || matchesHash(ref, linked.hash),
      );
      if (saved && !missingKeys(p).has(photoKey(saved))) item = saved;
    }
    if ("file" in item)
      return uploads.load(() => latest.current.p.library, item.name, item.file, p.id, signal);
    const data = { ...reset, ...referenceOf(item) };
    const photo = "img" in item ? { ...data, img: item.img } : await decode(data);
    return { photo, created: false, claimed: false };
  }
  async function pickPhoto(item: File | LibraryItem) {
    const request = new AbortController();
    requestPhoto.current?.abort();
    requestPhoto.current = request;
    setOpening(true);
    try {
      const { photo, claimed } = await resolvePhoto(item, request.signal);
      if (
        request.signal.aborted ||
        !dialog.current?.open ||
        latest.current.modal !== "Select photo" ||
        draftImport.current
      ) {
        if (claimed) await discardImports([photo]);
        return;
      }
      if (claimed) draftImport.current = photo;
      setDraft({ photo, linked: "source" in item ? item : undefined });
      show("photo");
    } catch {
      if (!request.signal.aborted) toast.error("Could not open " + item.name);
    } finally {
      if (!request.signal.aborted) setOpening(false);
    }
  }
  async function place(item: LibraryItem | { file: File; name: string }, target?: number | null) {
    if (selection?.length === 0 && target == null) return;
    const ids =
      selection?.length && (target == null || selection.includes(target))
        ? selection
        : members(face, target ?? tile);
    try {
      const { photo: image, claimed } = await resolvePhoto(item, lifetime.signal);
      if (
        !("source" in item && item.source.signal.aborted) &&
        commitImport(index, assign(face, ids, image))
      ) {
        if (claimed) adoptImports([image]);
        if ("source" in item) {
          item.savedId = photoKey(image);
          links.refresh();
        }
        if (view === "/p/$projectId/preview" && latest.current.view === view) showDesign();
      } else if (claimed) await discardImports([image]);
    } catch {
      if (lifetime.signal.aborted) return;
      if ("source" in item) {
        if (!item.source.signal.aborted)
          toast.error("Could not read this photo. Refresh or reconnect the folder and try again.");
        return;
      }
      toast.error("Could not place this photo. Try another image.");
    }
  }
  function desktopEvents(i?: number): React.DOMAttributes<HTMLElement> {
    if (!desktop) return {};
    return {
      onDoubleClick() {
        if (!selection) openEditor();
      },
      onDragOver(e) {
        if (!libraryDrag.current && !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setHover(i ?? tileAt(e));
      },
      onDragLeave() {
        setHover(null);
      },
      onDrop(e) {
        if (e.dataTransfer.files.length > 1) {
          setHover(null);
          return;
        }
        const file = e.dataTransfer.files[0];
        const item = libraryDrag.current ?? (file && { file, name: file.name });
        if (!item) return;
        e.preventDefault();
        e.stopPropagation();
        libraryDrag.current = null;
        setHover(null);
        place(item, i ?? tileAt(e));
      },
    };
  }
  function moveFace(i: number, j: number) {
    if (i < 0 || j < 0 || i >= faces.length || j >= faces.length || i === j) return;
    const updated = arrayMove(faces, i, j);
    setSelection(null);
    record({ faces: updated, index: updated.indexOf(face) });
  }
  function addFace() {
    setSelection(null);
    setMoving(false);
    record({ faces: faces.toSpliced(n, 0, blankFace()), index: n });
  }
  function deleteFace(i: number) {
    const remaining = fillFaces(faces.toSpliced(i, 1), n);
    const id = toast(faceName(i) + " deleted", {
      position: "top-center",
      action: {
        label: "Undo",
        onClick: (event) => {
          if (latest.current.leaving) {
            event.preventDefault();
            return;
          }
          if (lifetime.signal.aborted || latest.current.undoToast !== id) return;
          if (latest.current.modal === "Select photo" || latest.current.modal === "photo") {
            show("");
            latest.current.cancelDraft();
          }
          latest.current.undo();
        },
      },
    });
    setSelection(null);
    record(
      {
        faces: remaining,
        index: i === index ? Math.min(i, remaining.length - 1) : remaining.indexOf(face),
      },
      id,
    );
  }
  async function download() {
    try {
      const { file, name } = await runtime.runPromise(
        Effect.flatMap(OutputService, (service) => service.prints(p, model)),
      );
      downloadFile(file, name);
    } catch {
      toast.error("Could not export photos. Try saving as PDF.");
    }
  }
  function chooseProject(next: WorkspaceProject) {
    void navigate({ to: "/p/$projectId", params: { projectId: next.id } });
    show("");
  }
  const editing = draft?.photo ?? (f.empty ? undefined : f);
  return (
    <>
      <header inert={leaving}>
        <Brand />
        <button className="project" onClick={() => show("Projects")}>
          <Folder />
          <span title={p.name}>{p.name}</span>
        </button>
        {!printing && (
          <div className="history">
            <button title="Undo" aria-label="Undo" disabled={!canUndo} onClick={undo}>
              <Undo2 />
            </button>
            <button title="Redo" aria-label="Redo" disabled={!canRedo} onClick={redo}>
              <Redo2 />
            </button>
          </div>
        )}
        <button
          id="help"
          aria-label="Assembly guide"
          onClick={() =>
            navigate({ to: ".", search: (prev) => ({ ...prev, guide: true }), resetScroll: false })
          }
        >
          <BookOpen />
          Assembly guide
        </button>
      </header>
      <main
        inert={leaving}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (
            view === "/p/$projectId/preview" &&
            libraryDrag.current &&
            e.target instanceof Element &&
            e.target.closest(".preview")
          ) {
            const item = libraryDrag.current;
            libraryDrag.current = null;
            place(item);
          } else add(e.dataTransfer.files);
        }}
      >
        <aside>
          <div className="faceHeading between">
            <h2>Faces</h2>
            <button
              className="faceOptions"
              title="Edit faces and flexagon variant"
              aria-label="Face options"
              onClick={() => show("Face options")}
            >
              <Ellipsis />
            </button>
          </div>
          <div className="faceStrip">
            <div id="rows" className="expanded">
              {faces.map((a, i) => {
                const inactive = i >= n;

                return (
                  <div
                    key={i}
                    className={
                      "row " + (index === i ? "selected " : "") + (inactive ? "inactive" : "")
                    }
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      add(e.dataTransfer.files, i);
                    }}
                    onKeyDown={(e) => {
                      if (e.altKey && ["ArrowUp", "ArrowDown"].includes(e.key)) {
                        e.preventDefault();
                        const next = i + (e.key === "ArrowUp" ? -1 : 1);
                        moveFace(i, next);
                        e.currentTarget
                          .parentElement!.children[next]?.querySelector("button")
                          ?.focus();
                      }
                    }}
                  >
                    <button
                      aria-pressed={i === index}
                      aria-label={faceName(i) + (inactive ? ", inactive" : "")}
                      title={inactive ? "Inactive face · Edit" : "Edit face"}
                      onClick={() => {
                        change({ index: i });
                        showDesign();
                      }}
                    >
                      <Photo face={a} thumb />
                      <span>
                        <span className="faceLabel">Face </span>
                        {faceLetter(i)}
                        <small>
                          {!a.tiles[0].empty && members(a, 0).length === 6
                            ? a.tiles[0].name
                            : a.tiles.filter((t) => !t.empty).length + " of 6 filled"}
                        </small>
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
            <button
              className="quickAdd"
              aria-label="Add face"
              title="Add face"
              onClick={() => {
                addFace();
                showDesign();
              }}
            >
              <Plus />
            </button>
          </div>
          {!printing && !desktop && <PhotoActions {...actions} />}
          <div className="private">
            <LockKeyhole />
            Saved on this device
          </div>
        </aside>
        <section id="stage" data-workspace={!printing}>
          <nav aria-label="Workspace">
            {views.map(({ label, Icon, ...link }) => (
              <Link key={link.to} {...link} params={{ projectId: p.id }}>
                <Icon />
                {label}
              </Link>
            ))}
          </nav>
          <Workspace.Provider
            value={{
              p,
              model,
              desktop,
              face,
              hover,
              selection,
              active,
              tileControls,
              moving,
              setMoving,
              f,
              openEditor,
              updateFace,
              tile,
              choose,
              setSelection,
              canGroup,
              groupSelection,
              size,
              change,
              download,
            }}
          >
            <Outlet />
          </Workspace.Provider>
        </section>
        {desktop && (
          <Library
            key={p.id}
            project={p}
            actions={actions}
            folders={links.folders}
            connect={links.connect}
            drag={libraryDrag}
            apply={place}
            active={f}
          />
        )}
      </main>
      {modal === "photo" && editing && (
        <PhotoEditor
          dialog={photoDialog}
          existing={!draft || !!draft.copied}
          photo={editing}
          grouping={draft?.grouping}
          tile={draft ? (targets.length > 1 ? targets : targets[0]) : region}
          index={index}
          max={
            draft ? Math.max(targets.length > 1 ? 350 : 700, Math.ceil(draft.photo.zoom)) : maxZoom
          }
          close={() => {
            show(draft && !draft.grouping ? "Select photo" : "");
            cancelDraft();
          }}
          save={(updated) => {
            if (draft) {
              if (draft.linked) draft.linked.savedId = photoKey(updated);
              if (draftImport.current) adoptImports([draftImport.current]);
              draftImport.current = null;
              updateFace(assign(face, targets, updated));
              setSelection(null);
              setDraft(null);
            } else updateFace({ ...assign(face, active, updated), selected: tile });
            show("");
          }}
        />
      )}
      <dialog
        className={
          activeModal === "Select photo" || activeModal === "Project photos"
            ? "sourcePicker"
            : activeModal === "Face options"
              ? "faceSheet"
              : ""
        }
        ref={dialog}
        onCancel={(e) => {
          // A file input also emits a bubbling cancel when its chooser closes.
          if (e.target !== e.currentTarget) return;
          if (deleting) e.preventDefault();
          else closeModal();
        }}
        aria-label={activeModal}
      >
        {activeModal === "New project" ? (
          <Setup
            cancel={() => show("Projects")}
            start={(...args) => {
              start(...args);
              show("");
            }}
          />
        ) : (
          <div className="between">
            <h2>
              {activeModal === "Project photos"
                ? "Photos"
                : activeModal === "Face options"
                  ? "Edit faces"
                  : activeModal}
            </h2>
            <button title="Close" disabled={deleting} onClick={closeModal}>
              <X />
            </button>
          </div>
        )}
        {modal === "Select photo" && opening && <p role="status">Opening photo…</p>}
        <div id="body" inert={modal === "Select photo" && opening}>
          {(modal === "Select photo" || modal === "Project photos") && (
            <PhotoPicker
              project={p}
              folders={links.folders}
              connect={links.connect}
              uploads={uploads}
              remove={removePhotos}
              deleting={deleting}
              wedge={(photo, k) => <Photo face={photo} thumb wedge={k} />}
              tile={
                modal === "Select photo"
                  ? {
                      label:
                        faceName(index) +
                        " · " +
                        (targets.length === 6
                          ? "All 6 triangles"
                          : `${targets.length === 1 ? "Triangle" : "Triangles"} ${targets.map((i) => i + 1).join(", ")}`),
                      pick: pickPhoto,
                      copy: (photo, k) => {
                        const source = transfer(photo, k, targets[0]);
                        setDraft({
                          copied: true,
                          photo: targets.length === 1 ? source : { ...source, ...reset },
                        });
                        show("photo");
                      },
                    }
                  : undefined
              }
            />
          )}
          {modal === "Face options" && (
            <FaceOrder
              faces={faces}
              index={index}
              n={n}
              setVariant={(value) => change({ n: value, faces: fillFaces(faces, value) })}
              move={moveFace}
              add={addFace}
              thumbnail={(face) => <Photo face={face} thumb />}
              edit={(i) => {
                change({ index: i });
                show("");
                showDesign();
              }}
              remove={deleteFace}
            />
          )}
          {modal === "Projects" && (
            <>
              <p>Saved automatically in this browser.</p>
              <ProjectCopies
                project={p}
                disabled={uploads.busy}
                open={async (project, signal) => {
                  await restore(project, signal);
                  show("");
                }}
              />
              <ProjectList projects={projects} current={p.id} choose={chooseProject} />
              <Button disabled={uploads.busy} onClick={() => show("New project")}>
                <Plus />
                New project
              </Button>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = String(new FormData(e.currentTarget).get("rename") ?? "").trim();
                  if (name) {
                    change({ name });
                    show("");
                  }
                }}
              >
                <input
                  name="rename"
                  aria-label="Project name"
                  defaultValue={p.name}
                  required
                  maxLength={60}
                />
                <Button variant="outline">Rename</Button>
              </form>
            </>
          )}
          {activeModal === "Assembly guide" && (
            <AssemblyGuide p={p} model={model} fits={size.fits} />
          )}
        </div>
      </dialog>
      <div ref={paper} id="paper" />
      {createPortal(
        <Toaster
          theme="light"
          mobileOffset={{ top: !activeModal ? 126 : activeModal === "Face options" ? 8 : 72 }}
        />,
        toastHost,
      )}
    </>
  );
}
function AssemblyGuide({ p, model, fits }: { p: Project; model: Model; fits: boolean }) {
  const { prep, chain, folds, pairCaption, orientation } = instructions(p, model);
  const diagram = useRef<HTMLDivElement>(null);
  const band = useRef<HTMLDivElement>(null);
  const sides = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    diagram.current!.replaceChildren(joinDiagram(p, model));
    chainDiagrams(p, model).forEach((canvas, i) =>
      (i < 2 ? sides : band).current!.children[i % 2].lastElementChild!.replaceChildren(canvas),
    );
  }, [p, model]);
  const diagrams = (overview: boolean) => (
    <div
      className={overview ? "chainDiagram chainSides" : "chainDiagram"}
      ref={overview ? sides : band}
    >
      {(overview ? chainCaptions.slice(0, 2) : chainCaptions.slice(2)).map((label) => (
        <figure key={label}>
          <figcaption>{label}</figcaption>
          <div />
        </figure>
      ))}
    </div>
  );
  const steps = (items: typeof prep) => (
    <ol className="guideSteps">
      {items.map(([title, text]) => (
        <li key={title}>
          <strong>{title}</strong>
          <p>{text}</p>
        </li>
      ))}
    </ol>
  );
  return (
    <>
      {fits ? (
        <AssemblyDownload p={p} model={model} />
      ) : (
        <p>
          Select a compatible diameter and paper size in Print to see the individual print maps.
        </p>
      )}
      <h3>Guide to the markings</h3>
      <ul className="assemblyLegend">
        {guideLegend(p.printStyle).map(([mark, description]) => (
          <li key={mark}>
            <span
              aria-hidden="true"
              ref={(el) => {
                if (el) el.replaceChildren(legendIcon(mark));
              }}
            />
            {description}
          </li>
        ))}
      </ul>
      <h3>Match the photos</h3>
      <p>{orientation}</p>
      {diagrams(true)}
      {fits && (
        <>
          <h3>Photo print maps</h3>
          <Page p={p} model={model} guide />
        </>
      )}

      {steps(prep)}
      <h3>Fold the chain</h3>
      {diagrams(false)}
      {steps(chain)}
      <h3>Close the loop</h3>
      <div ref={diagram} className="joinDiagram" />
      <p>{pairCaption}</p>
      {steps(folds)}
      <h3>Folding references</h3>
      <p>{adaptation.join(" ")}</p>
      {references(p.n).map(([label, url]) => (
        <a className="guideSource" key={url} href={url} target="_blank" rel="noreferrer">
          {label}
        </a>
      ))}
      <h3>Tile list</h3>
      <p>{tileListHint(p)}</p>
      <ul className="assemblyTiles">
        {tileList(model, p).map(({ number, pic, face }) => (
          <li key={number}>
            <span
              aria-hidden="true"
              ref={(el) => {
                if (el) el.replaceChildren(tilePhoto(p, pic));
              }}
            />
            <div>
              <strong>{number}</strong>
              <small>{face}</small>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

export function AssemblyDownload({ p, model }: { p: Project; model: Model }) {
  const [busy, setBusy] = useState(false);
  async function download() {
    setBusy(true);
    try {
      const file = await runtime.runPromise(
        Effect.flatMap(OutputService, (service) => service.guide(p, model)),
      );
      downloadFile(file, p.name + "-" + p.printStyle + "-assembly.pdf");
    } catch {
      toast.error("Could not create the assembly guide.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <button className="assemblyDownload" disabled={busy} onClick={download}>
      <Download />
      {busy ? "Preparing guide…" : "Assembly guide (A4 PDF)"}
    </button>
  );
}

function ProjectList({
  projects,
  current,
  choose,
}: {
  projects: WorkspaceProject[];
  current?: string;
  choose: (project: WorkspaceProject) => void;
}) {
  return (
    <>
      {projects.map((a) => (
        <button
          key={a.id}
          className="projectChoice"
          aria-pressed={a.id === current}
          onClick={() => choose(a)}
        >
          <span>{a.name}</span>
          <span>
            {"stored" in a && a.stored.schemaVersion !== schemaVersion
              ? "Migrates on open"
              : a.n + " faces"}
          </span>
        </button>
      ))}
    </>
  );
}
