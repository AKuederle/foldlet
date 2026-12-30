import { faceLetter } from "./domain";
import type { PhotoRef, Photo, Tile, Project, WorkspaceProject, Store } from "./domain";
import type { Source, Connect, Listed } from "./sources";
import type { PreviewRef } from "./thumbnails";
export type LibraryItem = PhotoRef | Photo | Listed;
type Local = PreviewRef & { name: string };
function local(item: PhotoRef | { file: File; name: string }): item is Local {
  return "file" in item || !!item.id;
}
type Actions = ReturnType<typeof usePhotoUpload> & { manage: () => void };
import { original } from "./sources";
import { ConnectFolder, FolderBrowser } from "./Folder";
import { useEffect, useRef, useState } from "react";
import { FolderOpen, ImagePlus, Check, Trash2, ArrowLeft } from "lucide-react";
import {
  decode,
  discardImports,
  imageFiles,
  projectPhotos,
  photoKey as key,
  usesPhoto,
} from "./projects";
import { useQuery } from "@tanstack/react-query";
import { previewId, previewOptions } from "./thumbnails";
import { toast } from "sonner";

export function reportMissing({ name, id }: { name: string; id?: string }) {
  toast.error("Could not load " + name, { id: "preview-" + (id ?? name) });
}

function usePreview(item: PreviewRef & { name: string }, full: boolean, enabled = true) {
  const { data, error } = useQuery({ ...previewOptions(item, full), enabled });
  const name = item.name;
  const id = previewId(item);
  useEffect(() => {
    if (error) reportMissing({ name, id });
  }, [error, name, id]);
  return data;
}

export function Thumbnail({ item }: { item: LibraryItem | { file: File; name: string } }) {
  if ("download" in item) return <CloudThumbnail key={item.revision} item={item} />;
  if (!local(item))
    return (
      <img
        draggable={false}
        loading="lazy"
        decoding="async"
        src={import.meta.env.BASE_URL + item.name}
        alt=""
      />
    );
  return <LocalThumbnail key={previewId(item)} item={item} />;
}

function useVisible(enabled = false) {
  const placeholder = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(enabled);
  useEffect(() => {
    if (visible || !placeholder.current) return;
    const observer = new IntersectionObserver(
      (records) => {
        if (records.at(-1)?.isIntersecting) {
          observer.disconnect();
          setVisible(true);
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(placeholder.current);
    return () => observer.disconnect();
  }, [visible]);
  return [placeholder, visible] as const;
}

function CloudThumbnail({ item }: { item: Extract<Listed, { download: unknown }> }) {
  const [ref, visible] = useVisible();
  const { data } = useQuery({
    queryKey: ["folder", item.source.id, item.key, "thumbnail", item.revision],
    enabled: visible && !!item.thumbnail,
    retry: false,
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const blob = await item.thumbnail(signal);
      if (!blob.type.startsWith("image/")) throw Error("No preview");
      return blob;
    },
  });
  const [src, set] = useState("");
  useEffect(() => {
    if (!data) return;
    const url = URL.createObjectURL(data);
    set(url);
    return () => URL.revokeObjectURL(url);
  }, [data]);
  return src ? (
    <img draggable={false} src={src} alt={item.name} onError={() => set("")} />
  ) : (
    <b ref={ref} className="fileLabel">
      {item.name}
    </b>
  );
}

function LocalThumbnail({ item }: { item: Local }) {
  const [placeholder, visible] = useVisible(!item.file);
  const src = usePreview(item, false, visible);
  if (!src) return <i ref={placeholder} className="thumbPending" aria-hidden="true" />;
  return <img draggable={false} loading="lazy" decoding="async" src={src} alt="" />;
}

function PhotoPreview({ item }: { item: PhotoRef }) {
  if (!local(item))
    return <img draggable={false} src={import.meta.env.BASE_URL + item.name} alt="" />;
  return <LocalPhotoPreview item={item} />;
}

function LocalPhotoPreview({ item }: { item: Local }) {
  const src = usePreview(item, true);
  if (!src) return <Thumbnail item={item} />;
  return <img draggable={false} decoding="async" src={src} alt="" />;
}

export function usePhotoUpload(project: WorkspaceProject | undefined, store: Store) {
  const [uploads, setUploads] = useState(0);
  function upload(list: FileList | File[] | null, target = project) {
    return add(imageFiles(list), target);
  }
  async function add(images: File[], target: WorkspaceProject | undefined, entry?: Listed) {
    const signal = entry?.source.signal;
    setUploads((n) => n + 1);
    if (!target) return;
    const added: PhotoRef[] = [];
    let rejected = 0;
    try {
      if (entry) images = [await original(entry, entry.source.signal)];
      signal?.throwIfAborted();
      if (!images.length) return toast.error("Choose image files to add.");
      for (const file of images) {
        const item = { id: crypto.randomUUID(), name: file.name };
        try {
          await decode(item, file);
          added.push(item);
        } catch {
          rejected++;
        }
      }
      if (signal?.aborted) {
        await discardImports(added);
        return;
      }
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
    } catch (error) {
      if (!signal?.aborted) toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setUploads((n) => n - 1);
    }
  }

  return { busy: uploads > 0, upload, importPhoto: (entry: Listed) => add([], project, entry) };
}

export function PhotoActions({
  busy,
  upload,
  manage,
  desktop = false,
}: Actions & { desktop?: boolean }) {
  const files = useRef<HTMLInputElement>(null);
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
        onClick={() => files.current!.click()}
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

export function ProjectPhotos({
  project,
  children,
  remove,
  busy,
}: {
  project: Project;
  children: React.ReactNode;
  remove: (item: PhotoRef) => Promise<boolean>;
  busy: boolean;
}) {
  const [selected, select] = useState<string | null>(null);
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
        </div>
        {children}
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
    f.tiles.some((t) => usesPhoto(t, item)) ? [faceLetter(i)] : [],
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

export function Library({
  project,
  actions,
  folder,
  connect,
  drag,
  apply,
  active,
}: {
  project: Project;
  actions: Actions;
  folder: Source | null;
  connect: Connect;
  drag: React.RefObject<LibraryItem | null>;
  apply: (item: LibraryItem) => void;
  active: Tile;
}) {
  const [over, setOver] = useState(false);
  const used = project.faces
    .slice(0, project.n)
    .flatMap((f) => f.tiles)
    .filter((t) => !t.empty);
  const items = projectPhotos(project);
  function grid(list: LibraryItem[]) {
    return (
      <div className="libraryGrid">
        {list.map((item) => {
          const chosen = !active.empty && !("source" in item) && key(item) === key(active);
          const placed = !("source" in item) && used.some((t) => key(t) === key(item));
          return (
            <button
              key={"source" in item ? item.key : key(item)}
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
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)))
          setOver(false);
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
      {(items.length > 0 || folder) && <p>Click or drag a photo into place.</p>}
      <div className="libraryScroll">
        {folder ? (
          <>
            <FolderBrowser key={folder.id} folder={folder} connect={connect}>
              {grid}
            </FolderBrowser>
            <h3>Project photos</h3>
          </>
        ) : (
          <ConnectFolder connect={connect} />
        )}
        {items.length === 0 && <p>No photos in this project yet.</p>}
        {grid(items)}
      </div>
    </section>
  );
}
