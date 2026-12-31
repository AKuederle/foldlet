import { faceLetter } from "./domain";
import type { PhotoRef, Photo, Tile, Project, WorkspaceProject, Store } from "./domain";
import type { PhotoFolder, Connect, Listed } from "./sources";
import type { PreviewRef } from "./thumbnails";
export type LibraryItem = PhotoRef | Photo | Listed;
type Local = PreviewRef & { name: string };
function local(item: PhotoRef | { file: File; name: string }): item is Local {
  return "file" in item || !!item.id;
}
type Actions = ReturnType<typeof usePhotoUpload> & { manage: () => void };

import { ConnectFolder, ConnectedFolder } from "./Folder";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  FolderOpen,
  ImagePlus,
  Check,
  Trash2,
  ArrowLeft,
  Eye,
  EyeOff,
  Circle,
  CircleCheck,
} from "lucide-react";
import { decode, imageFiles, projectPhotos, photoKey as key } from "./projects";
import { useQuery } from "@tanstack/react-query";
import { previewId, previewOptions, folderPreviewOptions } from "./thumbnails";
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
  if ("source" in item) return <FolderThumbnail key={item.source.id} item={item} />;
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

function FolderThumbnail({ item }: { item: Listed }) {
  const { data: src } = useQuery(folderPreviewOptions(item));
  const [failed, fail] = useState(false);
  return src && !failed ? (
    <img draggable={false} src={src} alt={item.label} onError={() => fail(true)} />
  ) : (
    <b className="fileLabel">{item.label}</b>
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
  async function add(images: File[], target: WorkspaceProject | undefined) {
    if (!target) return;
    setUploads((n) => n + 1);
    const added: PhotoRef[] = [];
    let rejected = 0;
    try {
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
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setUploads((n) => n - 1);
    }
  }

  return { busy: uploads > 0, upload };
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
  remove: (items: PhotoRef[]) => Promise<boolean>;
  busy: boolean;
}) {
  const [selected, select] = useState<string | null>(null);
  const [confirm, ask] = useState(false);
  const items = projectPhotos(project);
  const item = items.find((t) => key(t) === selected);
  const [selection, setSelection] = useState<Set<string> | null>(null);
  const hold = useRef<number>(undefined);
  const held = useRef(false);
  const stop = () => window.clearTimeout(hold.current);
  useEffect(() => () => window.clearTimeout(hold.current), []);
  const origin = useRef({ x: 0, y: 0 });
  const byPhoto = useMemo(() => {
    const map = new Map<string, number[]>();
    project.faces.forEach((face, index) => {
      for (const tile of face.tiles) {
        const ref = tile.empty ? tile.unavailable : tile;
        if (!ref) continue;
        const id = key(ref);
        const indices = map.get(id);
        if (!indices) map.set(id, [index]);
        else if (indices.at(-1) !== index) indices.push(index);
      }
    });
    return map;
  }, [project.faces]);
  const usage = (photo: PhotoRef) => byPhoto.get(key(photo)) ?? [];
  const chosen = item ? [item] : items.filter((t) => selection?.has(key(t)));
  const affected = new Set(confirm ? chosen.flatMap(usage) : []);
  const confirmation = confirm && (
    <div className="photoConfirm">
      <p role="alert">
        Delete {chosen.length === 1 ? "this photo" : chosen.length + " photos"} from the project?{" "}
        {affected.size > 0 &&
          `This clears tiles on ${affected.size === 1 ? "face" : "faces"} ${[...affected]
            .sort((a, b) => a - b)
            .map(faceLetter)
            .join(", ")}. `}
        This can’t be undone. Original files stay where they are.
      </p>
      <div className="deleteActions">
        <button autoFocus disabled={busy} onClick={() => ask(false)}>
          Cancel
        </button>
        <button
          className="danger"
          disabled={busy}
          onClick={async () => {
            if (!(await remove(chosen))) return;
            select(null);
            setSelection(null);
            ask(false);
          }}
        >
          Delete from project
        </button>
      </div>
    </div>
  );
  // Keep the connection alive when switching between grid and detail.
  const connection = <div hidden={!!item}>{children}</div>;
  if (!item)
    return (
      <>
        <div className="galleryBar">
          <div className="between galleryTools">
            <span aria-live="polite">
              {selection
                ? selection.size + " selected"
                : items.length + (items.length === 1 ? " photo" : " photos")}
            </span>
            {selection && !confirm && (
              <button
                className="danger"
                aria-label="Delete selected photos"
                disabled={busy || !chosen.length}
                onClick={() => ask(true)}
              >
                <Trash2 />
              </button>
            )}
            {!!items.length && !confirm && (
              <button onClick={() => setSelection(selection ? null : new Set())}>
                {selection ? "Cancel" : "Select"}
              </button>
            )}
          </div>
          {confirmation}
        </div>
        {connection}
        {!items.length && <p>Photos you add or place on a tile appear here.</p>}
        <div className="projectGrid">
          {items.map((t) => {
            const id = key(t);
            const used = usage(t);
            const active = used.some((i) => i < project.n),
              inactive = used.some((i) => i >= project.n);
            const checked = selection?.has(id);
            const status = [active && "Used on active faces", inactive && "Used on inactive faces"]
              .filter(Boolean)
              .join(" · ");
            return (
              <button
                key={id}
                disabled={confirm}
                aria-label={(selection ? "Select " : "Preview ") + t.name}
                aria-description={status || "Not placed"}
                aria-pressed={checked}
                title={status || t.name}
                onContextMenu={(e) => e.preventDefault()}
                onPointerDown={(e) => {
                  held.current = false;
                  if (selection || e.button !== 0 || !e.isPrimary) return;
                  stop();
                  origin.current = { x: e.clientX, y: e.clientY };
                  hold.current = window.setTimeout(() => {
                    held.current = true;
                    setSelection(new Set([id]));
                  }, 450);
                }}
                onPointerMove={(e) => {
                  if (Math.hypot(e.clientX - origin.current.x, e.clientY - origin.current.y) > 10)
                    stop();
                }}
                onPointerUp={stop}
                onPointerCancel={stop}
                onPointerLeave={stop}
                onClick={(e) => {
                  if (held.current && e.detail) {
                    held.current = false;
                    return;
                  }
                  if (!selection) {
                    select(id);
                    return;
                  }
                  const next = new Set(selection);
                  if (checked) next.delete(id);
                  else next.add(id);
                  setSelection(next);
                }}
              >
                <Thumbnail item={t} />
                {!!used.length && (
                  <span className="usageBadge" aria-hidden="true">
                    {active && <Eye />}
                    {inactive && <EyeOff />}
                  </span>
                )}
                {selection && (
                  <span className="selectionBadge" aria-hidden="true">
                    {checked ? <CircleCheck /> : <Circle />}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </>
    );
  const used = usage(item);
  const active = used.filter((i) => i < project.n),
    inactive = used.filter((i) => i >= project.n);
  return (
    <>
      <div className="photoView">
        <button
          className="allPhotos"
          onClick={() => {
            select(null);
            ask(false);
          }}
        >
          <ArrowLeft />
          All photos
        </button>
        <PhotoPreview item={item} />
        <strong>{item.name}</strong>
        <p className="photoUsage">
          {!used.length && "Not placed on any face"}
          {!!active.length && (
            <span>
              <Eye /> Active · {active.map(faceLetter).join(", ")}
            </span>
          )}
          {!!inactive.length && (
            <span>
              <EyeOff /> Inactive · {inactive.map(faceLetter).join(", ")}
            </span>
          )}
        </p>
        {confirmation || (
          <button className="danger" onClick={() => ask(true)}>
            <Trash2 />
            Delete photo
          </button>
        )}
      </div>
      {connection}
    </>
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
  folder: PhotoFolder | null;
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
              title={"source" in item ? item.label : item.name}
              aria-label={"Place " + ("source" in item ? item.label : item.name)}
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
            <ConnectedFolder key={folder.id} folder={folder} connect={connect}>
              {grid(folder.photos)}
            </ConnectedFolder>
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
