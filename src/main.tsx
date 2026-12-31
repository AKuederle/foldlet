import { downloadFile } from "./download";
import { six, faceLetter, faceName } from "./domain";
import type {
  WorkspaceProject,
  Project,
  Face,
  Photo as DecodedPhoto,
  PhotoRef,
  Tile,
  Store,
  Address,
  Restore,
} from "./domain";
import type { Model } from "./model";
import type { PhotoFolder, Connect, Listed } from "./sources";
import type { LibraryItem } from "./Library";
import type { Start } from "./Setup";
import { zipSync } from "fflate";
import { ProjectCopies } from "./ProjectCopies";
import { ConnectFolder, ConnectedFolder } from "./Folder";
import { original } from "./sources";
import React, { useEffect, useRef, useState, useMemo, useLayoutEffect } from "react";
import { createPortal, flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  createHashHistory,
  createRouter,
  RouterProvider,
  createRootRoute,
  createRoute,
  useNavigate,
  Link,
  Outlet,
  useMatches,
} from "@tanstack/react-router";
import {
  BookOpen,
  Printer,
  ImagePlus,
  LockKeyhole,
  Pencil,
  Box,
  ChevronLeft,
  ChevronRight,
  Download,
  X,
  Plus,
  Folder,
  ImageUp,
  Undo2,
  Redo2,
  Hexagon,
  ArrowLeftRight,
  Ellipsis,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Library,
  PhotoActions,
  ProjectPhotos,
  Thumbnail,
  usePhotoUpload,
  reportMissing,
} from "./Library";
import { createAtom, useAtom } from "@tanstack/react-store";
import { QueryClientProvider } from "@tanstack/react-query";
import { photoQueries } from "./thumbnails";
import { PhotoEditor } from "./PhotoEditor";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import {
  referenceOf,
  projectPhotos,
  photoKey,
  clearPhotos,
  decode,
  discardImports,
  initial,
  blockedMessage,
  storageBlocked,
  WorkspaceConflict,
  reset,
  save,
  restoreFaces,
} from "./projects";
import {
  blankFace,
  fillFaces,
  allTiles,
  exchange,
  members,
  reframe,
  regroup,
  assign,
  transfer,
} from "./triangles";
import { useHistory } from "./useHistory";
import { draw, wedgeAt } from "./render";
import { PrintSize } from "./PrintSize";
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
import { Preview } from "./Preview";
import { Setup } from "./Setup";
import "./style.css";
import "./design-polish.css";
import "./tools-polish.css";
import "./setup.css";

type Swap = Address & { id: string; photo: Tile };
type ViewState = {
  p: Project;
  model: Model;
  desktop: boolean;
  face: Face;
  hover: number | null;
  selection: number[] | null;
  active: number[];
  tileControls: (i?: number) => React.DOMAttributes<HTMLElement>;
  swapFrom: Swap | null;
  setPending: (pending: Swap | null) => void;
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
function useWorkspace() {
  const context = React.useContext(Workspace);
  if (!context) throw Error("Missing editor");
  return context;
}
function editable(project: WorkspaceProject): project is Project {
  return project.faces.every((face) => face.tiles.every((t) => t.empty || "img" in t));
}

function Opening() {
  const [blocked] = useAtom(storageBlocked);
  return (
    <div className="loading" role="status">
      {blocked ? blockedMessage : "Opening fotoflex…"}
    </div>
  );
}

if (import.meta.env.PROD && "serviceWorker" in navigator)
  navigator.serviceWorker
    .register("./sw.js")
    .catch(() => toast.warning("Offline startup unavailable."));

const root = createRootRoute({
  component: App,
  notFoundComponent: DesignView,
  pendingComponent: Opening,
  pendingMs: 150,
  staleTime: Infinity,
  async loader() {
    const projects: WorkspaceProject[] = initial();
    const missing: PhotoRef[] = [];
    if (projects.length)
      projects[0] = {
        ...projects[0],
        faces: await restoreFaces(projects[0].faces, (item) => missing.push(referenceOf(item))),
      };
    // Keep a single editable workspace across all child routes.
    // The atom closes over its initial value, so seed large images after creation.
    const workspace = createAtom<WorkspaceProject[]>([]);
    workspace.set(projects);
    return { workspace, missing };
  },
});
const views = [
  { path: "/", label: "Design", Icon: Hexagon, component: DesignView },
  { path: "/preview", label: "3D preview", Icon: Box, component: PreviewView },
  { path: "/print", label: "Print", Icon: Printer, component: PrintView },
] as const;
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
const router = createRouter({
  history: createHashHistory(),
  routeTree: root.addChildren(
    views.map(({ path, component }) =>
      createRoute({ getParentRoute: () => root, path, component }),
    ),
  ),
});
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={photoQueries}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
);

const Photo = React.memo(function Photo({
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
function Page({ p, model, guide = false }: { p: Project; model: Model; guide?: boolean }) {
  const count = finishedSize(p).pages.length;
  const [selected, select] = useState(0);
  const page = Math.max(0, Math.min(selected, count - 1));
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
          <button aria-label="Previous print" disabled={!page} onClick={() => select(page - 1)}>
            <ChevronLeft />
          </button>
          <span aria-live="polite">
            Print {page + 1} of {count}
          </span>
          <button
            aria-label="Next print"
            disabled={page === count - 1}
            onClick={() => select(page + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
    </>
  );
}
function reportSaveError(error: unknown, message: string) {
  if (error instanceof WorkspaceConflict) {
    toast.error("Another tab changed this workspace. Changes here are unsaved.", {
      id: "workspace-conflict",
      duration: Infinity,
      action: { label: "Reload", onClick: () => location.reload() },
    });
  } else toast.error(message);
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
function App() {
  const { workspace, missing } = root.useLoaderData();
  const [projects, store] = useAtom<WorkspaceProject[]>(workspace);
  useEffect(() => {
    missing.forEach(reportMissing);
  }, [missing]);
  const [folder, setFolderState] = useState<PhotoFolder | null>(null);
  const uploads = usePhotoUpload(projects[0], store);
  function setFolder(next: PhotoFolder | null) {
    folder?.disconnect();
    setFolderState(next);
  }
  function start(project: WorkspaceProject, files: File[], folder: PhotoFolder | null) {
    setFolder(folder);
    store((all) => [project, ...all]);
    if (files.length) uploads.upload(files, project);
  }
  async function restore(project: Project, signal: AbortSignal) {
    const all = workspace.get();
    try {
      await save([project, ...all], signal);
    } catch (error) {
      throw Error(
        error instanceof WorkspaceConflict
          ? "Another tab changed the workspace. Reload before opening."
          : "Could not save this project. Check browser storage.",
      );
    }
    start(project, [], null);
  }
  useEffect(() => {
    if (!projects.length) return;
    save(projects).then(
      () => toast.dismiss("workspace-conflict"),
      (error) => reportSaveError(error, "Could not save this project. Check browser storage."),
    );
  }, [projects]);
  const current = projects[0];
  useEffect(() => {
    if (!current || editable(current)) return;
    let alive = true;
    restoreFaces(current.faces, reportMissing).then((faces) => {
      if (alive) store((all) => all.map((p) => (p.id === current.id ? { ...p, faces } : p)));
    });
    return () => {
      alive = false;
    };
  }, [current?.id, store]);
  if (!current)
    return (
      <div className="welcome">
        <Setup brand={<Brand />} start={start} restore={restore} />
      </div>
    );
  if (!editable(current)) return <Opening />;
  return (
    <Editor p={current} {...{ projects, store, folder, setFolder, uploads, start, restore }} />
  );
}
function Editor({
  p,
  projects,
  store,
  folder,
  setFolder,
  uploads,
  start,
  restore,
}: {
  p: Project;
  projects: WorkspaceProject[];
  store: Store;
  folder: PhotoFolder | null;
  setFolder: Connect;
  uploads: ReturnType<typeof usePhotoUpload>;
  start: Start;
  restore: Restore;
}) {
  const navigate = useNavigate(),
    view = useMatches().at(-1)!.routeId,
    printing = view === "/print";
  const [modal, show] = useState<
      | ""
      | "photo"
      | "Select photo"
      | "Project photos"
      | "Projects"
      | "New project"
      | "Face options"
      | "Assembly guide"
    >(""),
    [pending, setPending] = useState<Swap | null>(null),
    [selection, setSelection] = useState<number[] | null>(null),
    [draft, setDraft] = useState<{
      photo: DecodedPhoto;
      grouping?: boolean;
      copied?: boolean;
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
  const [blocked] = useAtom(storageBlocked);
  useEffect(() => {
    if (!blocked) return;
    const id = toast.info(blockedMessage, { duration: Infinity });
    return () => {
      toast.dismiss(id);
    };
  }, [blocked]);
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
  const { forget, record, undo, redo, canUndo, canRedo, undoToast } = useHistory(
    p,
    change,
    !printing && !modal,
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
      await save(withoutPhoto(projects));
    } catch (error) {
      reportSaveError(error, "Could not save this change.");
      return false;
    } finally {
      setDeleting(false);
    }
    forget(keys);
    store(withoutPhoto);
    discardImports(items).catch(() => toast.error("Could not remove the stored copy."));
    return true;
  }
  function updateFace(updated: Face, remember = true) {
    const patch = { faces: faces.with(index, updated) };
    if (remember) record(patch);
    else change(patch);
  }
  const swapFrom =
    pending && view === "/" && pending.id === p.id && pending.index < faces.length ? pending : null;
  useEffect(() => {
    if (!pending && !selection) return;
    function cancel(e: KeyboardEvent) {
      if (e.key === "Escape" && !modal) {
        setPending(null);
        setSelection(null);
      }
    }
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [pending, selection, modal]);
  useEffect(() => {
    setPending(null);
    setHover(null);
  }, [view, n, p.id, modal]);
  useLayoutEffect(() => {
    if (!pending) return;
    const source = faces[pending.index];
    if (
      !source ||
      source.selected !== pending.tile ||
      members(source, pending.tile).length !== 1 ||
      source.tiles[pending.tile] !== pending.photo
    )
      setPending(null);
  }, [faces, pending]);
  function swapTiles(from: Address, i: number) {
    setPending(null);
    if (from.index === index && from.tile === i) return;
    if (faces[from.index].tiles[from.tile].unavailable || face.tiles[i].unavailable)
      return toast.error("Reload the missing photo before swapping triangles.");
    record({ faces: exchange(faces, from, { index, tile: i }) });
  }
  function selectTile(i: number) {
    if (swapFrom) {
      swapTiles(swapFrom, i);
      return;
    }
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
      if (!desktop && !swapFrom && face.tiles[i].empty) choose([i]);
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
  useEffect(() => cancelHold, [view, modal, index, p.id]);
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
            if (!swapFrom && !selection) setSelection([target]);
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
        if (!selection && !swapFrom && e.shiftKey) setSelection([target]);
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
  const actionsNow = { p, record, modal, undo, cancelDraft, view, undoToast };
  const latest = useRef(actionsNow);
  latest.current = actionsNow;
  // Native modal dialogs make every element outside them inert. Move the
  // shared toast host without remounting Sonner or losing pending actions.
  const [toastHost] = useState(() => document.createElement("div"));
  useLayoutEffect(() => {
    const target = photoDialog.current ?? (modal ? dialog.current : document.body);
    toastHost.style.position = "fixed";
    target!.appendChild(toastHost);
    return () => toastHost.remove();
  }, [modal, toastHost]);
  useEffect(() => {
    const known = new Set(p.library.map((t) => t.id));
    const added = [];
    for (const { id, name } of faces.flatMap((a) => a.tiles).filter((t) => !t.empty)) {
      if (!id || known.has(id)) continue;
      added.push({ id, name });
      known.add(id);
    }
    if (added.length) change({ library: [...added, ...p.library] });
  }, [faces]);
  useEffect(() => {
    if (modal && modal !== "photo") dialog.current!.showModal();
    else dialog.current?.close();
  }, [modal]);
  useEffect(() => {
    if (modal === "Face options" && !document.activeElement?.closest(".faceScroll"))
      dialog.current!.querySelector("[data-current=true]")?.scrollIntoView({ block: "nearest" });
  }, [modal, faces.length]);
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

  function showDesign() {
    if (view !== "/") navigate({ to: "/" });
    if (matchMedia("(max-width:680px)").matches) window.scrollTo(0, 0);
  }
  function commitImport(start: number, updated: Face) {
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
      const decoded = await Promise.allSettled(
        list
          .slice(0, limit)
          .map((file) => decode({ ...reset, id: crypto.randomUUID(), name: file.name }, file)),
      );
      const result = decoded
        .filter((entry) => entry.status === "fulfilled")
        .map((entry) => entry.value);
      if (result.length !== decoded.length) {
        if (result.length) await discardImports(result);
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
        await discardImports(result);
        return;
      }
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
  async function pickPhoto(item: File | Listed) {
    const request = new AbortController();
    requestPhoto.current?.abort();
    requestPhoto.current = request;
    setOpening(true);
    try {
      const file = item instanceof File ? item : await original(item, request.signal);
      if (request.signal.aborted) return;
      const photo = await decode({ ...reset, id: crypto.randomUUID(), name: file.name }, file);
      if (
        request.signal.aborted ||
        !dialog.current?.open ||
        latest.current.modal !== "Select photo" ||
        draftImport.current
      ) {
        await discardImports([photo]);
        return;
      }
      draftImport.current = photo;
      setDraft({ photo });
      show("photo");
    } catch {
      if (!request.signal.aborted) toast.error("Could not open this photo. Try another image.");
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
      const file =
        "source" in item
          ? await original(item, item.source.signal)
          : "file" in item
            ? item.file
            : undefined;
      const ref =
        "file" in item || "source" in item
          ? { name: item.name, id: crypto.randomUUID() }
          : referenceOf(item);
      const data = { ...reset, ...ref };
      const image =
        "img" in item && item.img ? { ...data, img: item.img } : await decode(data, file);
      if (
        !("source" in item && item.source.signal.aborted) &&
        commitImport(index, assign(face, ids, image))
      ) {
        if (view === "/preview" && latest.current.view === view) showDesign();
      } else if (file) await discardImports([image]);
    } catch (error) {
      if ("source" in item) {
        if (!item.source.signal.aborted)
          toast.error(
            "Could not place photo. " + (error instanceof Error ? error.message : String(error)),
          );
        return;
      }
      toast.error("Could not place this photo. Try another image.");
    }
  }
  function desktopEvents(i?: number): React.DOMAttributes<HTMLElement> {
    if (!desktop) return {};
    return {
      onDoubleClick() {
        if (!selection && !swapFrom) openEditor();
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
    setPending(null);
    record({ faces: faces.toSpliced(n, 0, blankFace()), index: n });
  }
  function deleteFace(i: number) {
    const remaining = fillFaces(faces.toSpliced(i, 1), n);
    const id = toast(faceName(i) + " deleted", {
      position: "top-center",
      action: {
        label: "Undo",
        onClick: () => {
          if (latest.current.undoToast !== id) return;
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
    const name = p.name + "-" + p.printStyle + "-" + formats[format][0] + "-" + size.value + "mm";
    const jpeg = (page: number) =>
      new Promise<Blob>((resolve, reject) =>
        sheet(p, model, 300, false, page).toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error("JPEG export failed"))),
          "image/jpeg",
          0.98,
        ),
      );
    try {
      const multi = size.pages.length > 1;
      let file;
      if (multi) {
        const files: Record<string, Uint8Array> = {};
        for (const page of size.pages.keys()) {
          files[`Print ${page + 1} of ${size.pages.length}.jpg`] = new Uint8Array(
            await (await jpeg(page)).arrayBuffer(),
          );
        }
        file = new Blob([zipSync(files, { level: 0 })], { type: "application/zip" });
      } else file = await jpeg(0);
      downloadFile(file, name + (multi ? ".zip" : ".jpg"));
    } catch {
      toast.error("Could not export photos. Try saving as PDF.");
    }
  }
  function chooseProject(next: WorkspaceProject) {
    setFolder(null);
    store([next, ...projects.filter((a) => a.id !== next.id)]);
    show("");
    showDesign();
  }
  const editing = draft?.photo ?? (f.empty ? undefined : f);
  return (
    <>
      <header>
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
        <button id="help" aria-label="Assembly guide" onClick={() => show("Assembly guide")}>
          <BookOpen />
          Assembly guide
        </button>
      </header>
      <main
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (
            view === "/preview" &&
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
            {views.map(({ path, label, Icon }) => (
              <Link
                key={path}
                to={path}
                activeOptions={{ exact: true, includeSearch: false }}
                resetScroll={false}
              >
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
              swapFrom,
              setPending,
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
            folder={folder}
            connect={setFolder}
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
          modal === "Select photo" ? "sourcePicker" : modal === "Face options" ? "faceSheet" : ""
        }
        ref={dialog}
        onCancel={(e) => (deleting ? e.preventDefault() : show(""))}
        aria-label={modal}
      >
        {modal === "New project" ? (
          <Setup
            cancel={() => show("Projects")}
            start={(...args) => {
              start(...args);
              show("");
              showDesign();
            }}
          />
        ) : (
          <div className="between">
            <h2>{modal === "Face options" ? "Edit faces" : modal}</h2>
            <button title="Close" disabled={deleting} onClick={() => show("")}>
              <X />
            </button>
          </div>
        )}
        {modal === "Select photo" && opening && <p role="status">Opening photo…</p>}
        <div id="body" inert={modal === "Select photo" && opening}>
          {modal === "Select photo" && (
            <>
              <p>
                {faceName(index)} ·{" "}
                {targets.length === 6
                  ? "All 6 triangles"
                  : `${targets.length === 1 ? "Triangle" : "Triangles"} ${targets.map((i) => i + 1).join(", ")}`}
              </p>
              <label className="localPhoto">
                <ImagePlus />
                Choose from device
                <input
                  type="file"
                  accept="image/*"
                  aria-label="Choose from device"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const input = e.target;
                    input.value = "";
                    await pickPhoto(file);
                  }}
                />
              </label>
              {folder && folder.photos.length > 0 && (
                <>
                  <h3>{folder.root.name}</h3>
                  <div className="reuse">
                    {folder.photos.map((item) => (
                      <button
                        key={item.key}
                        aria-label={"Use " + item.label}
                        title={item.label}
                        onClick={() => pickPhoto(item)}
                      >
                        <Thumbnail item={item} />
                      </button>
                    ))}
                  </div>
                </>
              )}
              <h3>Project photos</h3>
              <div className="reuse">
                {projectPhotos(p).map((item) => (
                  <button
                    key={photoKey(item)}
                    aria-label={"Use " + item.name}
                    onClick={async (e) => {
                      const button = e.currentTarget;
                      const ref = referenceOf(item);
                      const img = "img" in item ? item.img : undefined;
                      try {
                        const photo = img
                          ? { ...ref, img, ...reset }
                          : await decode({ ...ref, ...reset });
                        if (!button.isConnected || latest.current.modal !== "Select photo") return;
                        setDraft({ photo });
                        show("photo");
                      } catch {
                        toast.error("Could not open " + item.name);
                      }
                    }}
                  >
                    <Thumbnail item={item} />
                  </button>
                ))}
              </div>
              {faces.map((other, j) => {
                if (j === index || !other.tiles.some((t) => !t.empty)) return null;
                return (
                  <div key={j}>
                    <h3>From {faceName(j)}</h3>
                    <div className="reuse">
                      {other.tiles.map((t, k) =>
                        t.empty ? null : (
                          <button
                            key={k}
                            aria-label={`Copy face ${faceLetter(j)} triangle ${k + 1}`}
                            onClick={() => {
                              const source = transfer(t, k, targets[0]);
                              setDraft({
                                copied: true,
                                photo: targets.length === 1 ? source : { ...source, ...reset },
                              });
                              show("photo");
                            }}
                          >
                            <Photo face={t} thumb wedge={k} />
                            <span>{k + 1}</span>
                          </button>
                        ),
                      )}
                    </div>
                  </div>
                );
              })}
            </>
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
                  showDesign();
                }}
              />
              {projects.map((a) => (
                <button
                  key={a.id}
                  className="projectChoice"
                  aria-pressed={a.id === p.id}
                  onClick={() => chooseProject(a)}
                >
                  <span>{a.name}</span>
                  <span>{a.n} faces</span>
                </button>
              ))}
              <Button onClick={() => show("New project")}>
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
          {modal === "Project photos" && (
            <ProjectPhotos busy={actions.busy || deleting} project={p} remove={removePhotos}>
              {!folder ? (
                <ConnectFolder connect={setFolder} />
              ) : (
                <ConnectedFolder key={folder.id} folder={folder} connect={setFolder}>
                  <p>
                    Select a tile to use a folder photo. Only photos you place are saved with the
                    project.
                  </p>
                </ConnectedFolder>
              )}
            </ProjectPhotos>
          )}
          {modal === "Assembly guide" && <AssemblyGuide p={p} model={model} fits={size.fits} />}
        </div>
      </dialog>
      <div ref={paper} id="paper" />
      {createPortal(
        <Toaster
          theme="light"
          mobileOffset={{ top: !modal ? 126 : modal === "Face options" ? 8 : 72 }}
        />,
        toastHost,
      )}
    </>
  );
}
function DesignView() {
  const {
    p,
    desktop,
    face,
    hover,
    selection,
    active,
    tileControls,
    swapFrom,
    setPending,
    f,
    openEditor,
    updateFace,
    tile,
    choose,
    setSelection,
    canGroup,
    groupSelection,
  } = useWorkspace();
  const { index, n } = p;
  return (
    <div className="space">
      <div className="editor">
        <div className="cropArea">
          <div id="object">
            <Photo
              id="hex"
              {...tileControls()}
              face={face}
              width={desktop ? 1600 : 960}
              height={desktop ? 1386 : 832}
              highlight={
                hover == null || selection?.includes(hover)
                  ? (selection ?? active)
                  : members(face, hover)
              }
              selecting={!!selection}
              aria-label="Select a triangle. Hold or Shift-click for multiple selection."
            />
          </div>
          {!selection && (
            <div className="floating glass">
              {swapFrom ? (
                <>
                  <strong role="status">Tap a destination triangle</strong>
                  <button onClick={() => setPending(null)}>
                    <X />
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <strong>{faceName(index)}</strong>
                  {!f.empty && (
                    <button onClick={openEditor} title="Edit photo" aria-label="Edit photo">
                      <Pencil /> Edit
                    </button>
                  )}
                  {active.length > 1 ? (
                    <button
                      onClick={() =>
                        updateFace({
                          ...face,
                          tiles: six(
                            face.tiles.map((t, i) =>
                              active.includes(i) ? { ...t, group: undefined } : t,
                            ),
                          ),
                        })
                      }
                    >
                      Ungroup
                    </button>
                  ) : (
                    !f.empty && (
                      <button
                        onClick={() =>
                          setPending({ index, tile, id: p.id, photo: face.tiles[tile] })
                        }
                      >
                        <ArrowLeftRight />
                        Swap
                      </button>
                    )
                  )}
                  <button onClick={() => choose(active)}>
                    {f.empty ? <ImagePlus /> : <ImageUp />}
                    {f.empty ? "Select photo" : "Replace"}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        {selection && (
          <div className="multiBar">
            <button aria-label="Cancel selection" onClick={() => setSelection(null)}>
              <X />
            </button>
            <strong aria-live="polite">{selection.length}/6</strong>
            <button
              onClick={() =>
                setSelection(
                  selection.length === 6
                    ? []
                    : [...selection, ...allTiles.filter((i) => !selection.includes(i))],
                )
              }
            >
              {selection.length === 6 ? "Deselect all" : "Select all"}
            </button>
            {canGroup && <button onClick={groupSelection}>Group</button>}
            <button
              className="primary"
              disabled={!selection.length}
              onClick={() => choose(selection)}
            >
              <ImagePlus />
              Select photo
            </button>
          </div>
        )}
        <div className="tiles" aria-label="Triangles" role="group">
          {face.tiles.map((_, i) => {
            const ids = members(face, i);
            if (i !== ids[0]) return null;
            return (
              <div key={i} className={ids.length > 1 ? "tileGroup" : "tileSingle"}>
                {ids.map((j) => (
                  <button
                    key={j}
                    title={"Triangle " + (j + 1)}
                    aria-label={"Triangle " + (j + 1)}
                    aria-pressed={(selection ?? active).includes(j)}
                    data-tile={j}
                    {...tileControls(j)}
                  >
                    {face.tiles[j].empty ? (
                      <Plus />
                    ) : (
                      <Photo face={face.tiles[j]} thumb wedge={j} />
                    )}
                    <span>{j + 1}</span>
                  </button>
                ))}
              </div>
            );
          })}
        </div>
        {!selection && (
          <span id="hint">
            {index >= n
              ? "Inactive face · Excluded from preview and print"
              : desktop
                ? "Shift-click to select multiple · Double-click to edit"
                : "Hold a triangle to select multiple"}
          </span>
        )}
      </div>
    </div>
  );
}
function PreviewView() {
  const { p, model } = useWorkspace();
  const { faces, n, index } = p;
  return (
    <Preview
      key={p.id + n + ":" + index}
      model={model}
      faces={faces}
      index={index < n ? index : 0}
    />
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
      <p>{tileListHint}</p>
      <ul className="assemblyTiles">
        {tileList(model, p.n).map(({ number, pic, face }) => (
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

function AssemblyDownload({ p, model }: { p: Project; model: Model }) {
  const [busy, setBusy] = useState(false);
  async function download() {
    setBusy(true);
    try {
      const { assemblyPdf } = await import("./assembly");
      downloadFile(await assemblyPdf(p, model), p.name + "-" + p.printStyle + "-assembly.pdf");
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
function PrintView() {
  const { p, model, size, change, download } = useWorkspace();
  const { format } = p;
  return (
    <>
      <div className="space">
        {size.fits ? (
          <Page key={p.printStyle} p={p} model={model} />
        ) : (
          <div className="invalidSize">
            {size.value > size.max
              ? p.printStyle === "taping"
                ? "This paper is too small for a triangle and its ruler marks."
                : "This paper is too small for a full strip."
              : "Enter a positive diameter."}
          </div>
        )}
      </div>
      <div id="footer">
        <PrintSize key={p.id} project={p} change={change} />
        <div className="printActions">
          <button id="go" className="primary" disabled={!size.fits} onClick={() => window.print()}>
            <Printer /> Print / Save PDF
          </button>
          <button id="download" disabled={!size.fits} onClick={download}>
            <Download />
            {size.pages.length > 1 ? "JPEGs (ZIP)" : "JPEG"}
          </button>
        </div>
        {size.fits && <AssemblyDownload p={p} model={model} />}
        <small>
          {formats[format][4]
            ? "At dm, order the matching JPEG size without cropping."
            : "Print one-sided at 100%. Turn off cropping, headers and footers."}
        </small>
      </div>
    </>
  );
}
