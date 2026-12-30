import React, { useEffect, useRef, useState, useMemo, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  createHashHistory,
  createRouter,
  RouterProvider,
  createRootRoute,
  createRoute,
  useNavigate,
  useLocation,
} from "@tanstack/react-router";
import {
  BookOpen,
  Printer,
  ImagePlus,
  Crop,
  GripVertical,
  LockKeyhole,
  Pencil,
  Box,
  ChevronLeft,
  ChevronRight,
  Move,
  FolderOpen,
  Download,
  X,
  Plus,
  Folder,
  ImageUp,
  Undo2,
  Redo2,
  Hexagon,
  Triangle,
  ArrowLeftRight,
  ArrowLeft,
  ArrowRight,
  Ellipsis,
  FileText,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PhotoEditor } from "./PhotoEditor";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import { create, decode, initial, reset, save, restoreFaces } from "./projects";
import { layout, exchange } from "./triangles";
import { useHistory } from "./useHistory";
import { useCrop } from "./useCrop";
import { crop, draw, centerOf, wedgeAt } from "./render";
import { PrintSize } from "./PrintSize";
import { formats, sheet, instructions, finishedSize } from "./print";
import { design } from "./model";
import { Preview } from "./Preview";
import "./style.css";

const root = createRootRoute({ component: App });
const paths = ["/", "/preview", "/print"];
const router = createRouter({
  history: createHashHistory(),
  routeTree: root.addChildren(
    paths.map((path) => createRoute({ getParentRoute: () => root, path, component: () => null })),
  ),
});
createRoot(document.getElementById("root")).render(<RouterProvider router={router} />);

function Photo({ face, thumb = false, ...props }) {
  const ref = useRef();
  useLayoutEffect(() => {
    draw(ref.current, face, thumb);
  }, [face, thumb]);
  return <canvas ref={ref} width={thumb ? 144 : 1600} height={thumb ? 144 : 1386} {...props} />;
}
function Page({ p, model, guide = false }) {
  const count = finishedSize(p).pages.length;
  const [selected, select] = useState(0);
  const page = Math.max(0, Math.min(selected, count - 1));
  const ref = useRef();
  useLayoutEffect(() => {
    const canvas = sheet(p, model, 140, guide, page);
    ref.current.replaceChildren(canvas);
  }, [p, model, guide, page]);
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
function App() {
  const navigate = useNavigate(),
    mode = Math.max(0, paths.indexOf(useLocation().pathname));
  const [projects, store] = useState(initial),
    [modal, show] = useState(""),
    [pending, setPending] = useState(null),
    [hover, setHover] = useState(null),
    [folder, setFolder] = useState([]);
  const files = useRef(),
    directory = useRef(),
    slot = useRef(),
    hold = useRef(),
    dragTile = useRef(),
    source = useRef(),
    dialog = useRef(),
    paper = useRef();
  const p = projects[0],
    { faces, n, index, format } = p,
    face = faces[index],
    tile = face.split ? face.selected : null,
    f = face.split ? face.tiles[tile] : face,
    model = useMemo(() => design(n), [n]),
    size = finishedSize(p),
    ready = faces.every((x) => x.img);
  const change = (patch) => store((all) => [{ ...all[0], ...patch }, ...all.slice(1)]);
  const { record, undo, redo, canUndo, canRedo } = useHistory(p, change, mode === 0 && !modal);
  function updateFace(updated, group, remember = true) {
    const patch = { faces: faces.with(index, updated) };
    if (remember) record(patch, group);
    else change(patch);
  }
  const swapFrom =
    pending && mode === 0 && pending.id === p.id && pending.index < n && faces[pending.index].split
      ? pending
      : null;
  useEffect(() => {
    if (!pending) return;
    function cancel(e) {
      if (e.key === "Escape") setPending(null);
    }
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [pending]);
  useEffect(() => {
    setPending(null);
    setHover(null);
  }, [mode, n, p.id, modal]);
  function swapTiles(from, i) {
    setPending(null);
    if (from.index === index && from.tile === i) return;
    record({ faces: exchange(faces, from, { index, tile: i }) });
  }
  function selectTile(i) {
    if (swapFrom && face.split) {
      swapTiles(swapFrom, i);
      return;
    }
    if (face.split && i !== tile) updateFace({ ...face, selected: i }, null, false);
  }
  function edit(patch, group) {
    setPending(null);
    const next = { ...f, ...patch };
    const { x, y } = crop(next, tile);
    const updated = { ...next, x, y };
    updateFace(face.split ? { ...face, tiles: face.tiles.with(tile, updated) } : updated, group);
  }
  const maxZoom = face.split ? 700 : 350;
  const handlers = useCrop(
    f,
    edit,
    ready && mode === 0 && !swapFrom && !modal,
    centerOf(tile),
    (pos) => selectTile(wedgeAt(pos)),
    maxZoom,
  );
  function openEditor() {
    show("photo");
  }
  function cancelHold() {
    clearTimeout(hold.current?.timer);
    hold.current = null;
  }
  useEffect(() => cancelHold, [mode, modal, index, p.id]);
  function withHold(events, i) {
    return {
      ...events,
      onContextMenu: (e) => e.preventDefault(),
      onPointerDown(e) {
        events.onPointerDown(e);
        if (hold.current || !e.isPrimary || e.button !== 0) {
          cancelHold();
          return;
        }
        hold.current = {
          x: e.clientX,
          y: e.clientY,
          timer: setTimeout(() => {
            if (i != null) selectTile(i);
            dragTile.current = null;
            openEditor();
          }, 480),
        };
      },
      onPointerMove(e) {
        if (hold.current) {
          if (Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) < 7) return;
          cancelHold();
        }
        events.onPointerMove(e);
      },
      onPointerUp(e) {
        cancelHold();
        events.onPointerUp(e);
      },
      onPointerCancel(e) {
        cancelHold();
        events.onPointerCancel(e);
      },
      onLostPointerCapture(e) {
        cancelHold();
        events.onLostPointerCapture?.(e);
      },
    };
  }
  function tileAt(e) {
    const target = document.elementFromPoint(e.clientX, e.clientY);
    const button = target?.closest("[data-tile]");
    if (button) return +button.dataset.tile;
    if (target?.id === "hex") {
      const rect = target.getBoundingClientRect();
      return wedgeAt({
        x: e.clientX - rect.x - rect.width / 2,
        y: e.clientY - rect.y - rect.height / 2,
      });
    }
    return null;
  }
  function tileEvents(i) {
    return {
      onPointerDown(e) {
        if (e.button !== 0) return;
        dragTile.current = { x: e.clientX, y: e.clientY, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove(e) {
        const drag = dragTile.current;
        if (!drag || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) drag.moved = true;
        if (drag.moved) setHover(tileAt(e));
      },
      onPointerUp(e) {
        setHover(null);
        const target = tileAt(e);
        if (dragTile.current?.moved && target != null) swapTiles({ index, tile: i }, target);
      },
      onPointerCancel() {
        setHover(null);
        dragTile.current = null;
      },
      onClick(e) {
        if (!e.detail || !dragTile.current?.moved) selectTile(i);
        dragTile.current = null;
      },
    };
  }
  const latest = useRef();
  latest.current = { p, record };
  useEffect(() => {
    try {
      save(projects);
    } catch {
      toast.error("Could not save this project. Check browser storage.");
    }
  }, [projects]);
  useEffect(() => {
    let alive = true;
    if (!ready)
      restoreFaces(faces, (name) => toast.error("Could not load " + name)).then((list) => {
        if (alive) change({ faces: list });
      });
    return () => {
      alive = false;
    };
  }, [p.id]);
  useEffect(() => {
    if (modal && modal !== "photo") dialog.current.showModal();
    else dialog.current?.close();
  }, [modal]);
  useEffect(() => {
    if (!ready) return;
    function prepare() {
      const [, w, h] = formats[format];
      const style = document.createElement("style");
      if (!size.fits) {
        paper.current.replaceChildren();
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
      paper.current.replaceChildren(style, ...prints);
    }
    function clear() {
      paper.current.replaceChildren();
    }
    window.addEventListener("beforeprint", prepare);
    window.addEventListener("afterprint", clear);
    return () => {
      window.removeEventListener("beforeprint", prepare);
      window.removeEventListener("afterprint", clear);
    };
  }, [p, model]);
  if (!ready) return <div className="loading">Opening Foldlet…</div>;
  function go(i) {
    navigate({ to: paths[i] });
    if (matchMedia("(max-width:680px)").matches) window.scrollTo(0, 0);
  }
  function pick(i) {
    setPending(null);
    slot.current = i;
    files.current.multiple = i == null;
    files.current.click();
  }
  async function add(list, target) {
    if (!list.length) return;
    const start =
      target ?? (face.split ? index : list.length >= n ? faces.findIndex((a) => !a.split) : index);
    const destination = faces[start];
    const slots = Array.from({ length: n }, (_, i) => (start + i) % n).filter(
      (i) => !faces[i].split,
    );
    const limit = destination.split ? 6 : slots.length;
    const firstTile = list.length >= 6 ? 0 : destination.selected;
    try {
      const result = await Promise.all(
        [...list]
          .slice(0, limit)
          .map((file) => decode({ ...reset, id: crypto.randomUUID(), name: file.name }, file)),
      );
      const current = latest.current.p;
      if (
        current.id !== p.id ||
        current.n !== n ||
        current.faces[start].split !== destination.split
      ) {
        toast.error("The layout changed. Select photos again.");
        return;
      }
      const copy = current.faces.slice();
      if (destination.split) {
        const tiles = copy[start].tiles.slice();
        result.forEach((v, i) => (tiles[(firstTile + i) % 6] = v));
        copy[start] = { ...copy[start], tiles, selected: firstTile };
      } else {
        result.forEach((v, i) => {
          const j = slots[i];
          copy[j] = { ...copy[j], ...v, split: false };
        });
      }
      latest.current.record({ faces: copy, index: start });
      toast.success(
        "Updated " +
          result.length +
          " photo" +
          (result.length > 1 ? "s" : "") +
          (list.length > limit ? " · first " + limit + " files used" : ""),
      );
      go(0);
    } catch {
      toast.error("Could not save the image. Check the file format and browser storage.");
    }
  }
  async function browse() {
    if (!window.showDirectoryPicker) {
      directory.current.click();
      return;
    }
    try {
      const handle = await window.showDirectoryPicker({ mode: "read" }),
        items = [];
      for await (const entry of handle.values())
        if (entry.kind === "file" && /\.(jpe?g|png|webp|avif|gif)$/i.test(entry.name))
          items.push(await entry.getFile());
      openFolder(items);
    } catch (e) {
      if (e.name !== "AbortError") directory.current.click();
    }
  }
  function openFolder(items) {
    const list = [...items].filter((f) => f.type.startsWith("image/"));
    if (!list.length) return toast.error("No supported images in this folder.");
    setFolder(list);
    show("Folder photos");
  }
  function swap(i, j) {
    if (i == null || j < 0 || j >= n) return;
    const copy = faces.slice();
    [copy[i], copy[j]] = [copy[j], copy[i]];
    record({ faces: copy, index: j });
  }
  function step(d) {
    let next = (index + d + n) % n;
    if (swapFrom) while (!faces[next].split) next = (next + d + n) % n;
    change({ index: next });
  }
  async function download() {
    const name = p.name + "-" + formats[format][0] + "-" + size.value + "mm";
    const jpeg = (page) =>
      new Promise((resolve, reject) =>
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
        const { zipSync } = await import("fflate");
        const files = {};
        for (const page of size.pages.keys()) {
          files[`Print ${page + 1} of ${size.pages.length}.jpg`] = new Uint8Array(
            await (await jpeg(page)).arrayBuffer(),
          );
        }
        file = new Blob([zipSync(files, { level: 0 })], { type: "application/zip" });
      } else file = await jpeg(0);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(file);
      a.download = name + (multi ? ".zip" : ".jpg");
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch {
      toast.error("Could not export photos. Try saving as PDF.");
    }
  }
  function chooseProject(next) {
    store([next, ...projects.filter((a) => a.id !== next.id)]);
    show("");
    go(0);
  }
  return (
    <>
      <header>
        <div className="brand">
          <svg width="37" height="40" viewBox="0 0 36 40" aria-hidden="true">
            <path fill="#ff5429" d="M1 10 18 0 35 10 18 20 18 40 1 30Z" />
            <path fill="#ff9567" d="M1 10 18 20 35 10 18 0Z" />
            <path fill="#ff592c" d="M1 10 18 0 18 20Z" />
            <path fill="#c93611" d="M18 20 35 10 35 30 18 40Z" />
            <path fill="#ff7448" d="M18 20 35 30 18 40Z" />
          </svg>{" "}
          Foldlet
        </div>
        <button className="project" onClick={() => show("Projects")}>
          <Folder />
          {p.name}
        </button>
        {mode === 0 && (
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
        <button className="primary" id="print" onClick={() => show("Print template")}>
          <Printer />
          Print template
        </button>
      </header>
      <main
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          add(e.dataTransfer.files);
        }}
      >
        <aside>
          <select
            aria-label="Flexagon variant"
            value={n}
            onChange={(e) => {
              const value = +e.target.value;
              change({
                n: value,
                max: Math.max(p.max || 3, value),
                index: Math.min(index, value - 1),
              });
            }}
          >
            {[3, 4, 6].map((k, i) => (
              <option key={k} value={k}>
                {["Tri", "Tetra", "Hexa"][i]}-hexaflexagon · {k} faces
              </option>
            ))}
          </select>
          <div className="faceHeading between">
            <h2>Faces</h2>
            <button
              className="mobileMore"
              aria-label="Face options"
              onClick={() => show("Face options")}
            >
              <Ellipsis />
            </button>
          </div>
          <div id="rows" className={p.max > 3 ? "expanded" : ""}>
            {faces.map((a, i) => {
              const disabled = i >= n;
              if (disabled && i >= (p.max || 3) && !a.id) return null;
              return (
                <div
                  key={i}
                  className={
                    "row " + (index === i ? "selected " : "") + (disabled ? "inactive" : "")
                  }
                  draggable={!disabled}
                  onDragStart={() => (source.current = i)}
                  onDragEnd={() => (source.current = null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (disabled) return;
                    if (e.dataTransfer.files.length) add(e.dataTransfer.files, i);
                    else swap(source.current, i);
                  }}
                  onKeyDown={(e) => {
                    if (!disabled && e.altKey && ["ArrowUp", "ArrowDown"].includes(e.key)) {
                      e.preventDefault();
                      swap(i, i + (e.key === "ArrowUp" ? -1 : 1));
                    }
                  }}
                >
                  <GripVertical />
                  <button
                    aria-pressed={i === index}
                    disabled={disabled}
                    onClick={() => {
                      change({ index: i });
                      go(0);
                    }}
                  >
                    <Photo face={a} thumb />
                    <span>
                      <span className="faceLabel">Face </span>
                      {i + 1}
                      <small>{a.split ? "6 triangles" : a.name}</small>
                    </span>
                  </button>
                  {disabled ? (
                    <LockKeyhole />
                  ) : (
                    <>
                      <button
                        className="replace"
                        aria-label={"Face " + (i + 1) + " options"}
                        title={"Face " + (i + 1) + " options"}
                        onClick={() => {
                          change({ index: i });
                          show("Face options");
                        }}
                      >
                        <Ellipsis />
                      </button>
                    </>
                  )}
                </div>
              );
            })}
          </div>
          <div className="uploads">
            <button id="add" onClick={() => pick()}>
              <ImagePlus />
              {face.split ? "Add triangle photos" : "Add photos"}
            </button>
            <button title="Open photo folder" aria-label="Open photo folder" onClick={browse}>
              <FolderOpen />
            </button>
          </div>
          <input
            id="files"
            ref={files}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              add([...e.target.files], slot.current);
              e.target.value = "";
            }}
          />
          <input
            ref={directory}
            type="file"
            webkitdirectory=""
            multiple
            hidden
            onChange={(e) => {
              openFolder(e.target.files);
              e.target.value = "";
            }}
          />
          <div className="private">
            <LockKeyhole />
            Saved on this device
          </div>
        </aside>
        <section id="stage" data-edit={mode === 0}>
          <nav>
            {[Pencil, Box, FileText].map((Icon, i) => (
              <button
                key={i}
                aria-pressed={mode === i}
                className={mode === i ? "active" : ""}
                onClick={() => go(i)}
              >
                <Icon />
                {["Edit", "3D preview", "Print layout"][i]}
              </button>
            ))}
          </nav>
          {mode === 1 ? (
            <Preview key={p.id + n + ":" + index} model={model} faces={faces} index={index} />
          ) : (
            <>
              <div className="space">
                {mode === 2 ? (
                  size.fits ? (
                    <Page p={p} model={model} />
                  ) : (
                    <div className="invalidSize">
                      Choose a diameter that fits the paper or select Fit.
                    </div>
                  )
                ) : (
                  <div className="editor">
                    <div className="cropArea">
                      <button
                        className="glass previous"
                        title="Previous face"
                        onClick={() => step(-1)}
                      >
                        <ChevronLeft />
                      </button>
                      <div id="object">
                        <Photo
                          id="hex"
                          face={hover == null ? face : { ...face, selected: hover }}
                          tabIndex={0}
                          aria-label="Drag to reposition. Pinch or scroll to zoom. Arrow keys move the photo."
                          {...(swapFrom
                            ? {
                                onClick: (e) => {
                                  const target = tileAt(e);
                                  if (face.split && target != null) swapTiles(swapFrom, target);
                                },
                              }
                            : withHold(handlers))}
                        />
                      </div>
                      <button className="glass next" title="Next face" onClick={() => step(1)}>
                        <ChevronRight />
                      </button>
                      <div className="floating glass">
                        {swapFrom ? (
                          <>
                            <strong role="status">
                              {face.split ? "Tap a destination triangle" : "Choose a triangle face"}
                            </strong>
                            <button onClick={() => setPending(null)}>
                              <X />
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <strong aria-live="polite">
                              Face {index + 1}
                              {face.split ? " · T" + (tile + 1) : " of " + n}
                            </strong>
                            <button onClick={openEditor} title="Edit photo" aria-label="Edit photo">
                              <Crop /> <span>Crop</span>
                            </button>
                            {face.split && (
                              <button
                                onClick={() => setPending({ index, tile, id: p.id })}
                                title="Swap selected triangle"
                              >
                                <ArrowLeftRight />
                                Swap
                              </button>
                            )}
                            <button onClick={() => pick(index)} title="Replace selected photo">
                              <ImageUp />
                              Replace
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    {face.split && (
                      <div className="tiles" aria-label="Triangles" role="group">
                        {face.tiles.map((t, i) => (
                          <button
                            key={i}
                            title={"Triangle " + (i + 1) + " · " + t.name}
                            aria-label={"Triangle " + (i + 1)}
                            aria-pressed={tile === i}
                            data-tile={i}
                            {...(swapFrom ? tileEvents(i) : withHold(tileEvents(i), i))}
                          >
                            <Photo face={t} thumb />
                            <span>{i + 1}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    <span id="hint">
                      <Move />
                      {face.split
                        ? "Hold a triangle to edit · Drag thumbnails to swap"
                        : "Hold to edit · Drag to move · Pinch to zoom"}
                    </span>
                  </div>
                )}
              </div>
              {mode === 2 && (
                <div id="footer">
                  <PrintSize project={p} change={change} />
                  <button
                    disabled={!size.fits}
                    title={
                      size.pages.length > 1 ? "Download all JPEGs as ZIP" : "Download current JPEG"
                    }
                    onClick={download}
                  >
                    <Download />
                    {size.pages.length > 1 ? "JPEGs (ZIP)" : "JPEG"}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </main>
      {modal === "photo" && (
        <PhotoEditor
          photo={f}
          tile={tile}
          index={index}
          max={maxZoom}
          close={() => show("")}
          save={(draft) => {
            edit(draft);
            show("");
          }}
        />
      )}
      <dialog ref={dialog} onCancel={() => show("")} aria-label={modal}>
        <div className="between">
          <h2>{modal}</h2>
          <button title="Close" onClick={() => show("")}>
            <X />
          </button>
        </div>
        <div id="body">
          {modal === "Face options" && (
            <div className="options">
              <p>Layout for Face {index + 1}</p>
              <div className="layoutSwitch" role="group" aria-label="Face layout">
                {[false, true].map((split) => (
                  <button
                    key={String(split)}
                    aria-pressed={!!face.split === split}
                    onClick={() => {
                      if (!!face.split !== split) updateFace(layout(face, split));
                      show("");
                      go(0);
                    }}
                  >
                    {split ? <Triangle /> : <Hexagon />}
                    {split ? "Triangles" : "Whole face"}
                  </button>
                ))}
              </div>
              <p>
                Use one photo across the face or a separate photo in each triangle. Both layouts
                keep their edits.
              </p>
              <button
                onClick={() => {
                  show("");
                  pick(index);
                }}
              >
                <ImageUp />
                Replace photo
              </button>
              <button
                disabled={!index}
                onClick={() => {
                  swap(index, index - 1);
                  show("");
                }}
              >
                <ArrowLeft />
                Move earlier
              </button>
              <button
                disabled={index === n - 1}
                onClick={() => {
                  swap(index, index + 1);
                  show("");
                }}
              >
                <ArrowRight />
                Move later
              </button>
            </div>
          )}
          {modal === "Projects" && (
            <>
              <p>Saved automatically in this browser.</p>
              {projects.map((a) => (
                <button key={a.id} onClick={() => chooseProject(a)}>
                  {a.name} · {a.n} faces
                </button>
              ))}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = e.target.elements.project.value.trim();
                  if (name) chooseProject(create(name));
                }}
              >
                <input required name="project" placeholder="New project name" maxLength="60" />
                <Button>
                  <Plus />
                  Create
                </Button>
              </form>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = e.target.elements.rename.value.trim();
                  if (name) {
                    change({ name });
                    show("");
                  }
                }}
              >
                <input name="rename" defaultValue={p.name} required maxLength="60" />
                <Button variant="outline">Rename</Button>
              </form>
            </>
          )}
          {modal === "Folder photos" && (
            <>
              <p>
                Choose a photo for Face {index + 1}
                {face.split ? ", triangle " + (tile + 1) : ""}.
              </p>
              <div className="gallery">
                {folder.map((file, i) => (
                  <Tile
                    key={i}
                    file={file}
                    select={() => {
                      add([file], index);
                      show("");
                    }}
                  />
                ))}
              </div>
            </>
          )}
          {modal === "Assembly guide" && (
            <>
              <p>
                Match each map to its print. Orange dots mark the corners that meet at the center.
              </p>
              <Page p={p} model={model} guide />
              {instructions(n).map(([title, text], i) => (
                <div key={i}>
                  <strong>
                    {i + 1}. {title}
                  </strong>
                  <p>{text}</p>
                </div>
              ))}
            </>
          )}
          {modal === "Print template" && (
            <>
              <p>
                In the system print dialog, check that{" "}
                <strong>{formats[format][0]} landscape</strong> is selected. Print one-sided at 100%
                scale with headers, footers and automatic fitting off.
              </p>
              <PrintSize project={p} change={change} dialog />
              <p>
                {size.fits &&
                  (size.pages.length > 1
                    ? `Print all ${size.pages.length} sheets at the same size.`
                    : "All six pieces fit on one print.")}{" "}
                Choose thin matte paper and turn off automatic cropping. The assembly guide stays
                here in Foldlet.
              </p>
              <Button
                variant="outline"
                id="review"
                onClick={() => {
                  go(2);
                  show("");
                }}
              >
                View layout
              </Button>
              <Button
                id="go"
                disabled={!size.fits}
                onClick={() => {
                  show("");
                  setTimeout(() => window.print(), 100);
                }}
              >
                <Printer />
                Print / Save PDF
              </Button>
              <Button variant="outline" id="download" disabled={!size.fits} onClick={download}>
                <Download />
                {size.pages.length > 1 ? "Download JPEGs (ZIP)" : "Download JPEG"}
              </Button>
            </>
          )}
        </div>
      </dialog>
      <div ref={paper} id="paper" />
      <Toaster theme="light" />
    </>
  );
}
function Tile({ file, select }) {
  const [url, set] = useState();
  useEffect(() => {
    const u = URL.createObjectURL(file);
    set(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return (
    <button onClick={select}>
      <img loading="lazy" src={url} alt={file.name} />
    </button>
  );
}
