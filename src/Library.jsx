import { useEffect, useRef, useState } from "react";
import { FolderOpen, ImagePlus, Check, X, Trash2, ArrowLeft } from "lucide-react";
import { decode, projectPhotos, photoKey as key, usesPhoto } from "./projects";
import {
  evictFullPhoto,
  acquireFullPhoto,
  acquireThumbnail,
  loadFullPhoto,
  loadThumbnail,
  peekFullPhoto,
  peekThumbnail,
  previewKey,
  releaseFullPhoto,
  releaseThumbnail,
} from "./thumbnails";
import { toast } from "sonner";

export function Thumbnail({ item }) {
  const cacheKey = previewKey(item);
  const cached = cacheKey ? peekThumbnail(item) : null;
  const placeholder = useRef();
  const [entry, setEntry] = useState(() => cached);

  useEffect(() => {
    if (!cacheKey) {
      setEntry(null);
      return;
    }
    let alive = true;
    let held = null;
    const hit = peekThumbnail(item);
    let observer;
    setEntry(hit);
    if (hit) {
      held = acquireThumbnail(hit);
    } else if (item.file && placeholder.current && window.IntersectionObserver) {
      observer = new IntersectionObserver(
        (records) => {
          if (!alive || !records.at(-1).isIntersecting) return;
          observer.disconnect();
          load();
        },
        { rootMargin: "200px" },
      );
      observer.observe(placeholder.current);
    } else load();
    function load() {
      loadThumbnail(item)
        .then((loaded) => {
          if (!alive || !loaded) return;
          held = acquireThumbnail(loaded);
          setEntry(loaded);
        })
        .catch(() => {
          if (alive) toast.error("Could not load " + (item.name ?? item.file?.name ?? "photo"));
        });
    }
    return () => {
      alive = false;
      observer?.disconnect();
      releaseThumbnail(held);
    };
  }, [cacheKey]);

  if (!cacheKey) {
    return (
      <img
        draggable={false}
        loading="lazy"
        decoding="async"
        src={import.meta.env.BASE_URL + item.name}
        alt=""
      />
    );
  }
  const active = entry?.key === cacheKey ? entry : cached;
  if (!active?.url) return <i ref={placeholder} className="thumbPending" aria-hidden="true" />;
  return <img draggable={false} loading="lazy" decoding="async" src={active.url} alt="" />;
}

function PhotoPreview({ item }) {
  const cacheKey = previewKey(item);
  const initialFull = cacheKey ? peekFullPhoto(item) : null;
  const initialThumb = cacheKey && !initialFull ? peekThumbnail(item) : null;
  const [view, setView] = useState(() => ({
    key: cacheKey,
    url: initialFull?.url ?? initialThumb?.url ?? null,
  }));

  useEffect(() => {
    if (!cacheKey) return;
    let alive = true;
    let heldThumb = null;
    let heldFull = null;

    const fullHit = peekFullPhoto(item);
    if (fullHit) {
      heldFull = acquireFullPhoto(fullHit);
      setView({ key: cacheKey, url: fullHit.url });
      return () => {
        alive = false;
        releaseFullPhoto(heldFull);
      };
    }

    const thumbHit = peekThumbnail(item);
    if (thumbHit) {
      heldThumb = acquireThumbnail(thumbHit);
      setView({ key: cacheKey, url: thumbHit.url });
    }

    loadFullPhoto(item)
      .then(async (loaded) => {
        if (!alive || !loaded) return;
        heldFull = acquireFullPhoto(loaded);
        // Decode the full-size image before swapping src so the thumbnail stays visible with no blank flash.
        const probe = new Image();
        probe.src = loaded.url;
        await probe.decode();
        loaded.decoded = true;
        if (!alive) return;
        setView({ key: cacheKey, url: loaded.url });
      })
      .catch(() => {
        if (alive) {
          evictFullPhoto(item);
          toast.error("Could not load " + item.name);
        }
      });

    return () => {
      alive = false;
      releaseThumbnail(heldThumb);
      releaseFullPhoto(heldFull);
    };
  }, [cacheKey]);

  if (!cacheKey) {
    return <img draggable={false} src={import.meta.env.BASE_URL + item.name} alt="" />;
  }
  const src = view.key === cacheKey ? view.url : (initialFull?.url ?? initialThumb?.url ?? null);
  if (!src) return <i className="thumbPending" aria-hidden="true" />;
  return <img draggable={false} decoding="async" src={src} alt="" />;
}

export function usePhotoUpload(project, store) {
  const [uploads, setUploads] = useState(0);
  async function upload(list, target = project) {
    const images = [...list].filter((f) => f.type.startsWith("image/"));
    if (!images.length) return toast.error("Choose image files to add.");
    setUploads((n) => n + 1);
    const added = [];
    let rejected = 0;
    try {
      for (const file of images) {
        const item = { id: crypto.randomUUID(), name: file.name };
        try {
          await decode(item, file);
          added.push(item);
        } catch {
          rejected++;
        }
      }
    } finally {
      if (rejected && !added.length)
        toast.error(
          "Could not add " +
            rejected +
            " of " +
            images.length +
            " photos. Check file formats and storage.",
        );
      if (added.length) {
        store((all) =>
          all.map((p) => (p.id === target.id ? { ...p, library: [...added, ...p.library] } : p)),
        );
        if (rejected)
          toast.warning(
            added.length + " added · " + rejected + " failed. Check file formats and storage.",
          );
        else
          toast.success(
            added.length === 1
              ? "Photo added to project"
              : added.length + " photos added to project",
          );
      }
      setUploads((n) => n - 1);
    }
  }

  return { busy: uploads > 0, upload };
}

export function PhotoActions({ busy, upload, manage, desktop = false }) {
  const files = useRef();
  return (
    <div className={desktop ? "libraryActions" : "uploads"}>
      <input
        type="file"
        id="files"
        multiple
        hidden
        ref={files}
        accept="image/*"
        onChange={(e) => {
          upload(e.target.files);
          e.target.value = "";
        }}
      />
      <button
        id={desktop ? undefined : "add"}
        className={desktop ? "primary" : ""}
        disabled={busy}
        onClick={() => files.current.click()}
      >
        <ImagePlus />
        {busy ? "Adding…" : "Add photos"}
      </button>
      <button title="Project photos" aria-label="Project photos" onClick={manage}>
        <FolderOpen />
      </button>
    </div>
  );
}

export function ProjectPhotos({ project, browse, remove, busy }) {
  const [selected, select] = useState(null);
  const [confirm, ask] = useState(false);
  const items = projectPhotos(project);
  const item = items.find((t) => key(t) === selected);
  if (!item)
    return (
      <>
        <div className="between galleryTools">
          <span>
            {items.length} {items.length === 1 ? "photo" : "photos"}
          </span>
          <button onClick={browse}>
            <FolderOpen />
            Open device folder
          </button>
        </div>
        {items.length === 0 && <p>Add photos or open a folder to get started.</p>}
        <div className="projectGrid">
          {items.map((t) => (
            <button
              key={key(t)}
              aria-label={"Preview " + t.name}
              onClick={() => {
                select(key(t));
                ask(false);
              }}
            >
              <Thumbnail item={t} />
            </button>
          ))}
        </div>
      </>
    );
  const used = project.faces.flatMap((f, i) =>
    f.tiles.some((t) => usesPhoto(t, item)) ? [i + 1] : [],
  );
  return (
    <div className="photoView">
      <button className="allPhotos" onClick={() => select(null)}>
        <ArrowLeft />
        All photos
      </button>
      <PhotoPreview item={item} />
      <strong>{item.name}</strong>
      <p className="photoUsage">
        {used.length
          ? "Used on " + (used.length === 1 ? "face " : "faces ") + used.join(", ")
          : "Not placed on any face"}
      </p>
      {confirm ? (
        <>
          <p role="alert">
            {used.length > 0 && "Deleting this photo clears its triangles. "}
            This can’t be undone. The original stays on your device.
          </p>
          <div className="deleteActions">
            <button autoFocus onClick={() => ask(false)}>
              Cancel
            </button>
            <button
              className="danger"
              disabled={busy}
              onClick={async () => {
                if (!(await remove(item))) return;
                select(null);
                ask(false);
              }}
            >
              Delete from project
            </button>
          </div>
        </>
      ) : (
        <button className="danger" onClick={() => ask(true)}>
          <Trash2 />
          Delete photo
        </button>
      )}
    </div>
  );
}

export function Library({ project, actions, folder, clear, drag, apply, active }) {
  const [over, setOver] = useState(false);
  const used = project.faces
    .slice(0, project.n)
    .flatMap((f) => f.tiles)
    .filter((t) => !t.empty);
  const items = projectPhotos(project);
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
                e.dataTransfer.setData("application/x-fotoflex", "photo");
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
        if (e.dataTransfer.files.length) actions.upload(e.dataTransfer.files);
      }}
    >
      <h2>
        Project photos <small>{items.length}</small>
      </h2>
      <PhotoActions {...actions} desktop />
      {(items.length > 0 || folder.length > 0) && <p>Click or drag a photo into place.</p>}
      <div className="libraryScroll">
        {folder.length > 0 && (
          <>
            <div className="between">
              <h3>Device folder</h3>
              <button title="Close folder" onClick={clear}>
                <X />
              </button>
            </div>
            {grid(folder.map((file) => ({ file, name: file.name })))}
          </>
        )}
        {folder.length > 0 && <h3>Project photos</h3>}
        {items.length === 0 && <p>No photos in this project yet.</p>}
        {grid(items)}
      </div>
    </section>
  );
}
