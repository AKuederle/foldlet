import { observable } from "./observable";
import { useSyncExternalStore } from "react";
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
import { useEffect, useRef, useState } from "react";
import { FolderOpen, ImagePlus, Check } from "lucide-react";
import {
  adoptImports,
  discardImports,
  referenceOf,
  importPhoto,
  imageFiles,
  projectPhotos,
  photoKey as key,
  type RepairedPhoto,
} from "./projects";
import { useQuery } from "@tanstack/react-query";
import { photoQueries, previewId, previewOptions, folderPreviewOptions } from "./thumbnails";
import { imageAccept } from "./heic";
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

export function PhotoPreview({ item }: { item: PhotoRef }) {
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
  const [pending] = useState(() => observable(0));
  const uploads = useSyncExternalStore(pending.subscribe, pending.get);
  const [repairs, setRepairs] = useState<Map<string, RepairedPhoto> | null>(null);
  async function load(...args: Parameters<typeof importPhoto>) {
    // Direct drops and linked placements also have to finish before a
    // deletion or project switch can release their staging claims.
    pending.set(pending.get() + 1);
    const result = await importPhoto(...args).finally(() => pending.set(pending.get() - 1));
    if (result.repaired) {
      const id = key(result.photo);
      void photoQueries.invalidateQueries({ queryKey: ["photo", id] });
      setRepairs((current) =>
        new Map(current).set(id, {
          img: result.photo.img,
          hash: result.photo.hash,
          sourceHash: result.photo.id !== undefined ? result.photo.sourceHash : undefined,
        }),
      );
    }
    return result;
  }
  function upload(list: FileList | File[] | null, target = project) {
    return add(imageFiles(list), target);
  }
  async function add(images: (File | Listed)[], target = project) {
    if (!target) return;
    pending.set(pending.get() + 1);
    const added: PhotoRef[] = [];
    let batch: PhotoRef[] = [];
    let lastInsertedKey: string | null = null;
    const links = new Map<Listed, PhotoRef>();
    let restored = false;
    let rejected = 0;
    const publishBatch = async (includeLinks: boolean) => {
      if (!batch.length && (!includeLinks || !links.size)) return;
      const pending = batch;
      batch = [];
      const superseded: PhotoRef[] = [];
      store((all) =>
        all.map((p) => {
          if (p.id !== target.id) return p;
          const byHash = new Map(p.library.filter((t) => t.hash).map((t) => [t.hash, t]));
          const byKey = new Set(p.library.map(key));
          if (includeLinks) {
            for (const [entry, photo] of links)
              entry.savedId = key(byHash.get(photo.hash) ?? photo);
          }
          const fresh = pending.filter((item) => {
            if (byKey.has(key(item))) return false;
            const existing = item.hash ? byHash.get(item.hash) : undefined;
            if (!existing) return true;
            if (key(existing) !== key(item)) superseded.push(item);
            return false;
          });
          if (!fresh.length) return p;
          const anchorIndex = lastInsertedKey
            ? p.library.findIndex((item) => key(item) === lastInsertedKey)
            : -1;
          const nextLibrary =
            anchorIndex >= 0
              ? [
                  ...p.library.slice(0, anchorIndex + 1),
                  ...fresh,
                  ...p.library.slice(anchorIndex + 1),
                ]
              : [...fresh, ...p.library];
          lastInsertedKey = key(fresh[fresh.length - 1]);
          return { ...p, library: nextLibrary };
        }),
      );
      adoptImports(pending.filter((item) => !superseded.includes(item)));
      if (superseded.length) await discardImports(superseded);
    };
    try {
      if (!images.length) return toast.error("Choose image files to add.");
      for (const image of images) {
        try {
          const file = image instanceof File ? image : image.file;
          const library = [...target.library, ...added];
          const { photo, claimed, repaired } = await load(
            library,
            image.name,
            file,
            target.id,
            image instanceof File ? undefined : image.source.signal,
          );
          if (!(image instanceof File)) links.set(image, photo);
          // A separate draft may have prepared the file first. Adopt our own
          // claim even when that draft has not published the photo yet.
          if (claimed && library.some((item) => key(item) === key(photo))) {
            await discardImports([photo]);
          } else if (claimed) {
            const ref = referenceOf(photo);
            added.push(ref);
            batch.push(ref);
            if (batch.length >= 5) await publishBatch(false);
          }
          if (repaired) restored = true;
        } catch {
          rejected++;
        }
      }
      // Another placement can finish during a folder import.
      await publishBatch(true);
      if (restored) toast.success("Restored missing photos");
      else if (!added.length && !rejected) toast("Already in this project");
      if (rejected && !added.length)
        toast.error(
          "Could not add " +
            rejected +
            " of " +
            images.length +
            " photos. Check file formats and storage.",
        );
      if (added.length) {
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
      pending.set(pending.get() - 1);
    }
  }

  return {
    busy: uploads > 0,
    isBusy: () => pending.get() > 0,
    upload,
    add,
    load,
    repairs,
    setRepairs,
  };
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
        accept={imageAccept}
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

export function Library({
  project,
  actions,
  folders,
  connect,
  drag,
  apply,
  active,
}: {
  project: Project;
  actions: Actions;
  folders: PhotoFolder[];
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
  const savedByHash = new Map<string, string>();
  for (const item of items) {
    if (item.hash) savedByHash.set(item.hash, key(item));
    if (item.id !== undefined && item.sourceHash) savedByHash.set(item.sourceHash, key(item));
  }
  function grid(list: LibraryItem[]) {
    return (
      <div className="libraryGrid">
        {list.map((item) => {
          const id =
            "source" in item
              ? (item.savedId ?? (item.hash ? savedByHash.get(item.hash) : undefined))
              : key(item);
          const chosen = !active.empty && id === key(active);
          const placed = used.some((t) => key(t) === id);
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
      {(items.length > 0 || folders.length > 0) && <p>Click or drag a photo into place.</p>}
      <div className="libraryScroll">
        {folders.map((folder) => (
          <ConnectedFolder key={folder.id} folder={folder} connect={connect}>
            {grid(folder.photos)}
          </ConnectedFolder>
        ))}
        <ConnectFolder connect={connect} />
        {folders.length > 0 && <h3>Project photos</h3>}
        {items.length === 0 && <p>No photos in this project yet.</p>}
        {grid(items)}
      </div>
    </section>
  );
}
