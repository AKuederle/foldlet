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
  RotateCcw,
  RotateCw,
  FlipHorizontal2,
  RefreshCcw,
  GripVertical,
  LockKeyhole,
  Pencil,
  Box,
  Layers,
  ChevronLeft,
  ChevronRight,
  Move,
  FolderOpen,
  Download,
  X,
  Plus,
  Folder,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import { create, decode, initial, reset, save } from "./projects";
import { crop, draw } from "./render";
import { formats, count, sheet, instructions } from "./print";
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
function Page({ p, model, page, guide = false }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const canvas = sheet(p, model, page, 140);
    if (guide) {
      const strip = document.createElement("canvas");
      strip.width = canvas.width;
      strip.height = canvas.height * 0.31;
      strip.getContext("2d").drawImage(canvas, 0, -canvas.height * 0.105);
      ref.current.replaceChildren(strip);
      return;
    }
    ref.current.replaceChildren(canvas);
  }, [p, page, model, guide]);
  return <div ref={ref} id={guide ? "diagram" : "layout"} />;
}
function App() {
  const navigate = useNavigate(),
    mode = Math.max(0, paths.indexOf(useLocation().pathname));
  const [projects, store] = useState(initial),
    [modal, show] = useState(""),
    [page, setPage] = useState(0),
    [folder, setFolder] = useState([]);
  const files = useRef(),
    directory = useRef(),
    slot = useRef(),
    drag = useRef(),
    source = useRef(),
    dialog = useRef(),
    paper = useRef();
  const p = projects[0],
    { faces, n, index, format } = p,
    f = faces[index],
    model = useMemo(() => design(n), [n]),
    ready = faces.every((x) => x.img);
  const change = (patch) => store((all) => [{ ...all[0], ...patch }, ...all.slice(1)]);
  function edit(patch) {
    const next = { ...f, ...patch },
      { x, y } = crop(next);
    change({ faces: faces.map((a, i) => (i === index ? { ...next, x, y } : a)) });
  }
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
      Promise.all(
        faces.map(async (a) => {
          try {
            return await decode(a);
          } catch {
            toast.error("Could not load " + a.name);
            return { ...a, img: (await decode(create("").faces[0])).img };
          }
        }),
      ).then((list) => {
        if (alive) change({ faces: list });
      });
    return () => {
      alive = false;
    };
  }, [p.id]);
  useEffect(() => {
    if (modal) dialog.current.showModal();
    else dialog.current?.close();
  }, [modal]);
  useEffect(() => {
    if (!ready) return;
    function prepare() {
      const [, w, h] = formats[format];
      const style = document.createElement("style");
      style.textContent =
        "@page{size:" +
        w +
        "mm " +
        h +
        "mm;margin:0} @media print{#paper canvas{height:" +
        (h - 0.6) +
        "mm}}";
      paper.current.replaceChildren(
        style,
        ...Array.from({ length: count(format) }, (_, i) => sheet(p, model, i)),
      );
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
    setPage(0);
  }
  function pick(i) {
    slot.current = i;
    files.current.multiple = i == null;
    files.current.click();
  }
  async function add(list, target) {
    if (!list.length) return;
    const start = target ?? (list.length >= n ? 0 : index);
    try {
      const result = await Promise.all(
        [...list]
          .slice(0, n)
          .map((file) => decode({ ...reset, id: crypto.randomUUID(), name: file.name }, file)),
      );
      store((all) =>
        all.map((a) => {
          if (a.id !== p.id) return a;
          const copy = a.faces.slice();
          result.forEach((v, i) => (copy[(start + i) % n] = v));
          return { ...a, faces: copy, index: Math.min(start, a.n - 1) };
        }),
      );
      toast.success("Updated " + result.length + " photo" + (result.length > 1 ? "s" : ""));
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
    change({ faces: copy, index: j });
  }
  function step(d) {
    if (mode === 2) setPage((page + d + count(format)) % count(format));
    else change({ index: (index + d + n) % n });
  }
  function download(i) {
    sheet(p, model, i).toBlob(
      (blob) => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = p.name + "-" + formats[format][0] + "-" + (i + 1) + ".jpg";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      },
      "image/jpeg",
      0.98,
    );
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
              setPage(0);
            }}
          >
            {[3, 4, 6].map((k, i) => (
              <option key={k} value={k}>
                {["Tri", "Tetra", "Hexa"][i]}-hexaflexagon · {k} faces
              </option>
            ))}
          </select>
          <h2>Faces</h2>
          <p>Select a face to edit its photo.</p>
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
                    disabled={disabled}
                    onClick={() => {
                      change({ index: i });
                      go(0);
                    }}
                  >
                    <Photo face={a} thumb />
                    <span>
                      Face {i + 1}
                      <small>{a.name}</small>
                    </span>
                  </button>
                  {disabled ? (
                    <LockKeyhole />
                  ) : (
                    <>
                      <div className="reorder">
                        <button disabled={!i} aria-label="Move up" onClick={() => swap(i, i - 1)}>
                          <ArrowUp />
                        </button>
                        <button
                          disabled={i === n - 1}
                          aria-label="Move down"
                          onClick={() => swap(i, i + 1)}
                        >
                          <ArrowDown />
                        </button>
                      </div>
                      <button title={"Replace photo " + (i + 1)} onClick={() => pick(i)}>
                        <RefreshCcw />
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
              Add photos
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
          <div className="adjust">
            <Separator />
            <div className="between">
              <h2>Adjust photo</h2>
              <button id="reset" onClick={() => edit(reset)}>
                <RefreshCcw />
                Reset
              </button>
            </div>
            <div className="between zoom">
              <label htmlFor="zoom">Zoom</label>
              <output>{f.zoom}%</output>
            </div>
            <input
              type="range"
              id="zoom"
              min="100"
              max="350"
              value={f.zoom}
              style={{ "--fill": (f.zoom - 100) / 2.5 + "%" }}
              onChange={(e) => edit({ zoom: +e.target.value })}
            />
            <div className="tools">
              {[-1, 1].map((d) => (
                <button
                  key={d}
                  title={d < 0 ? "Rotate left" : "Rotate right"}
                  onClick={() => edit({ r: f.r + d * f.flip, x: -d * f.y, y: d * f.x })}
                >
                  {d < 0 ? <RotateCcw /> : <RotateCw />}
                </button>
              ))}
              <button title="Flip horizontally" onClick={() => edit({ x: -f.x, flip: -f.flip })}>
                <FlipHorizontal2 />
              </button>
            </div>
          </div>
          <div className="private">
            <LockKeyhole />
            Saved on this device
          </div>
        </aside>
        <section id="stage" data-edit={mode === 0}>
          <nav>
            {[Pencil, Box, Layers].map((Icon, i) => (
              <button key={i} className={mode === i ? "active" : ""} onClick={() => go(i)}>
                <Icon />
                {["Edit", "3D preview", "Print layout"][i]}
              </button>
            ))}
          </nav>
          {mode === 1 ? (
            <Preview key={p.id + n} model={model} faces={faces} index={index} />
          ) : (
            <>
              <div className="space">
                {mode === 2 ? (
                  <Page p={p} model={model} page={page} />
                ) : (
                  <div id="object">
                    <Photo
                      id="hex"
                      face={f}
                      tabIndex={0}
                      aria-label="Drag or use arrow keys to reposition"
                      onPointerDown={(e) => {
                        e.currentTarget.setPointerCapture(e.pointerId);
                        drag.current = [e.clientX, e.clientY, f.x, f.y];
                      }}
                      onLostPointerCapture={() => (drag.current = null)}
                      onPointerMove={(e) => {
                        if (!drag.current) return;
                        const [x, y, a, b] = drag.current,
                          s = 2 / e.currentTarget.clientWidth;
                        edit({ x: a + s * (e.clientX - x), y: b + s * (e.clientY - y) });
                      }}
                      onKeyDown={(e) => {
                        if (e.key.startsWith("Arrow")) {
                          e.preventDefault();
                          edit({
                            x: f.x + 0.04 * ((e.key === "ArrowRight") - (e.key === "ArrowLeft")),
                            y: f.y + 0.04 * ((e.key === "ArrowDown") - (e.key === "ArrowUp")),
                          });
                        }
                      }}
                    />
                  </div>
                )}
              </div>
              <div id="footer">
                <div id="pager">
                  <button title="Previous" onClick={() => step(-1)}>
                    <ChevronLeft />
                  </button>
                  <strong id="counter">
                    {mode === 2
                      ? "Page " + (page + 1) + " of " + count(format)
                      : "Face " + (index + 1) + " of " + n}
                  </strong>
                  <button title="Next" onClick={() => step(1)}>
                    <ChevronRight />
                  </button>
                </div>
                <span id="hint">
                  {mode === 2 ? (
                    formats[format][0] +
                    " · " +
                    (page === count(format) - 1
                      ? "Assembly guide"
                      : format >= 2
                        ? "Section " + "ABC"[page]
                        : "Cut template")
                  ) : (
                    <>
                      <Move />
                      Drag photo to reposition
                    </>
                  )}
                </span>
              </div>
            </>
          )}
        </section>
      </main>
      <dialog ref={dialog} onCancel={() => show("")} aria-label={modal}>
        <div className="between">
          <h2>{modal}</h2>
          <button title="Close" onClick={() => show("")}>
            <X />
          </button>
        </div>
        <div id="body">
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
              <p>Choose a photo for Face {index + 1}.</p>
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
              <Page p={p} model={model} page={count(format) - 1} guide />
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
                <strong>{formats[format][0]} landscape</strong> is selected. Print one-sided at
                actual size with headers and footers off.
              </p>
              <label htmlFor="format">Paper or photo size</label>
              <select
                id="format"
                value={format}
                onChange={(e) => {
                  change({ format: +e.target.value });
                  setPage(0);
                }}
              >
                {formats.map(([name], i) => (
                  <option key={name} value={i}>
                    {name} · {i < 2 ? "1 sheet" : "3 prints"} + guide
                  </option>
                ))}
              </select>
              <p>
                {format < 2
                  ? "All three sections fit on one sheet."
                  : "Order three uncropped photo prints, one for each section. Choose thin matte stock."}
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
                onClick={() => {
                  show("");
                  setTimeout(() => window.print(), 100);
                }}
              >
                <Printer />
                Print / Save PDF
              </Button>
              <p>Download individual JPEGs</p>
              <div id="downloads">
                {Array.from({ length: count(format) }, (_, i) => (
                  <Button variant="outline" key={i} onClick={() => download(i)}>
                    <Download />
                    {i === count(format) - 1 ? "Guide" : format < 2 ? "Template" : "ABC"[i]}
                  </Button>
                ))}
              </div>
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
