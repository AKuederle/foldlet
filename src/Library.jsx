import { useEffect, useRef, useState } from "react";
import { FolderOpen, ImagePlus, Check, X } from "lucide-react";
import { photo, samples } from "./projects";
import { toast } from "sonner";

function Thumbnail({ item }) {
  const [url, set] = useState();
  useEffect(() => {
    if (!item.id && !item.file) return;
    let alive = true,
      local;
    Promise.resolve(item.file ?? photo(item.id))
      .then((file) => {
        if (alive && file) {
          local = URL.createObjectURL(file);
          set(local);
        }
      })
      .catch(() => toast.error("Could not load " + item.name));
    return () => {
      alive = false;
      if (local) URL.revokeObjectURL(local);
    };
  }, [item.id, item.file]);
  return (
    <img
      draggable={false}
      loading="lazy"
      src={item.id || item.file ? url : import.meta.env.BASE_URL + item.name}
      alt=""
    />
  );
}

export function Library({ project, store, folder, browse, clear, drag, apply, active }) {
  const files = useRef();
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const used = project.faces
    .slice(0, project.n)
    .flatMap((f) => (f.split ? f.tiles : [f]))
    .filter((t) => !t.empty);
  const key = (t) => t.id ?? t.name;
  const items = [
    ...new Map(
      [
        ...(project.library ?? []),
        ...samples,
        ...project.faces.flatMap((f) => [f, ...(f.tiles ?? [])]),
      ]
        .filter((t) => !t.empty)
        .map((t) => [key(t), t]),
    ).values(),
  ];
  async function upload(list) {
    const images = [...list].filter((f) => f.type.startsWith("image/"));
    if (!images.length) return toast.error("Choose image files to add.");
    setBusy(true);
    const added = [];
    try {
      for (const file of images) {
        const id = crypto.randomUUID();
        await photo(id, file);
        added.push({ id, name: file.name });
      }
    } catch {
      toast.error("Could not save all photos. Check device storage.");
    } finally {
      if (added.length)
        store((all) =>
          all.map((p) =>
            p.id === project.id ? { ...p, library: [...added, ...(p.library ?? [])] } : p,
          ),
        );
      setBusy(false);
    }
  }
  function grid(list) {
    return (
      <div className="libraryGrid">
        {list.map((item, i) => {
          const chosen = !active.empty && !item.file && key(item) === key(active);
          const placed = !item.file && used.some((t) => key(t) === key(item));
          return (
            <button
              key={item.file ? i : key(item)}
              title={item.name}
              aria-label={"Place " + item.name}
              aria-pressed={chosen}
              draggable
              onDragStart={(e) => {
                drag.current = item;
                e.dataTransfer.setData("application/x-foldlet", "photo");
                e.dataTransfer.effectAllowed = "copy";
              }}
              onDragEnd={() => {
                drag.current = null;
              }}
              onClick={() => apply(item)}
            >
              <Thumbnail item={item} />
              {placed && (
                <span>
                  <Check />
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <section
      className={"library" + (over ? " receiving" : "")}
      aria-label="Photo library"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        if (e.dataTransfer.files.length) upload(e.dataTransfer.files);
      }}
    >
      <h2>Photos</h2>
      <div className="libraryActions">
        <button className="primary" disabled={busy} onClick={() => files.current.click()}>
          <ImagePlus />
          {busy ? "Adding…" : "Add photos"}
        </button>
        <button title="Open photo folder" aria-label="Open photo folder" onClick={browse}>
          <FolderOpen />
        </button>
        <input
          type="file"
          multiple
          hidden
          ref={files}
          accept="image/*"
          onChange={(e) => {
            upload(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
      <p>Drag a photo onto the canvas or click to fill your selection.</p>
      <div className="libraryScroll">
        {folder.length > 0 && (
          <>
            <div className="between">
              <h3>Open folder</h3>
              <button title="Close folder" onClick={clear}>
                <X />
              </button>
            </div>
            {grid(folder.map((file) => ({ file, name: file.name })))}
          </>
        )}
        <h3>
          Project photos <small>{items.length}</small>
        </h3>
        {grid(items)}
      </div>
    </section>
  );
}
