import { useEffect, useMemo, useRef, useState } from "react";
import { Tabs, DropdownMenu as Menu } from "radix-ui";
import {
  ChevronDown,
  Circle,
  CircleCheck,
  FolderCheck,
  Eye,
  EyeOff,
  Link2,
  ImagePlus,
  Trash2,
  ArrowLeft,
  Ellipsis,
  RefreshCw,
  Unlink,
  CheckCheck,
  FolderOpen,
} from "lucide-react";
import { faceLetter, faceName, type PhotoRef, type Photo, type Project } from "./domain";
import {
  type PhotoFolder,
  type Connect,
  type Listed,
  refreshFolder,
  sameEntry,
  deviceFolder,
} from "./sources";
import { ConnectFolder } from "./Folder";
import { PhotoPreview, Thumbnail, type LibraryItem, type usePhotoUpload } from "./Library";
import { missingKeys, photoKey as key, projectPhotos } from "./projects";
import { imageAccept } from "./heic";

type TilePicker = {
  label: string;
  pick: (item: File | LibraryItem) => void;
  copy: (photo: Photo, index: number) => void;
};
type PickerProps = {
  project: Project;
  tile?: TilePicker;
  folders: PhotoFolder[];
  connect: Connect;
  uploads: ReturnType<typeof usePhotoUpload>;
  deleting: boolean;
  remove: (photos: PhotoRef[]) => Promise<boolean>;
  wedge: (photo: Photo, index: number) => React.ReactNode;
};
const tabKey = "fotoflex.photoTab";
type Tab = "project" | "linked";

function useSelection<T>() {
  const [values, set] = useState(new Set<T>());
  function toggle(items: T[]) {
    const next = new Set(values);
    const remove = items.every((item) => next.has(item));
    for (const item of items)
      if (remove) next.delete(item);
      else next.add(item);
    set(next);
  }
  return { values, toggle, set };
}

function useLongPress() {
  const timer = useRef<number>(undefined);
  const origin = useRef({ x: 0, y: 0 });
  const held = useRef(false);
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => stop, []);
  return (
    press: () => void,
    longPress?: () => void,
  ): React.ButtonHTMLAttributes<HTMLButtonElement> => ({
    onContextMenu: (e) => {
      if (longPress) e.preventDefault();
    },
    onPointerDown(e) {
      held.current = false;
      if (!longPress || e.button !== 0 || !e.isPrimary) return;
      stop();
      origin.current = { x: e.clientX, y: e.clientY };
      timer.current = window.setTimeout(() => {
        held.current = true;
        longPress();
      }, 450);
    },
    onPointerMove(e) {
      if (Math.hypot(e.clientX - origin.current.x, e.clientY - origin.current.y) > 10) stop();
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onClick(e) {
      if (held.current && e.detail) {
        held.current = false;
        return;
      }
      press();
    },
  });
}

type Entry = {
  item: LibraryItem;
  saved?: PhotoRef;
  checked?: boolean;
  disabled?: boolean;
  action: "Preview" | "Select" | "Use" | "Added";
  press: () => void;
  hold?: () => void;
};
function PhotoGrid({
  entries,
  usage,
  activeCount,
}: {
  entries: Entry[];
  usage: Map<string, number[]>;
  activeCount: number;
}) {
  const events = useLongPress();
  // With flex-grow and flex-basis proportional to each image's aspect ratio,
  // all photos in a row reach the same height as their row fills the width.
  return (
    <div
      className="projectGrid"
      onLoadCapture={(e) => {
        const img = e.target;
        if (img instanceof HTMLImageElement && img.naturalHeight)
          img
            .closest("button")
            ?.style.setProperty(
              "--ratio",
              String(Math.min(2, Math.max(0.65, img.naturalWidth / img.naturalHeight))),
            );
      }}
    >
      {entries.map(({ item, saved, checked, disabled, action, press, hold }) => {
        const linked = "source" in item;
        const name = linked ? item.label : item.name;
        const faces = saved ? (usage.get(key(saved)) ?? []) : [];
        const active = faces.some((i) => i < activeCount),
          inactive = faces.some((i) => i >= activeCount);
        const status =
          [active && "Used on active faces", inactive && "Used on inactive faces"]
            .filter(Boolean)
            .join(" · ") || (saved ? "In project · Not placed" : "Linked folder only");
        return (
          <button
            key={linked ? item.key : key(item)}
            title={name + " · " + status}
            aria-description={status}
            aria-label={action + " " + name}
            aria-pressed={checked}
            disabled={disabled}
            {...events(press, hold)}
          >
            <Thumbnail item={item} />
            {saved && (
              <span className="usageBadge" aria-hidden="true">
                {active && <Eye />}
                {inactive && <EyeOff />}
                {!faces.length && <FolderCheck />}
              </span>
            )}
            {checked !== undefined && (
              <span className="selectionBadge" aria-hidden="true">
                {checked ? <CircleCheck /> : <Circle />}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

type LinkedProps = Pick<PickerProps, "tile" | "connect"> & {
  folder: PhotoFolder;
  visible: boolean;
  setRefreshing: (busy: boolean) => void;
  busy: boolean;
  saved: (item: Listed) => PhotoRef | undefined;
  selected: ReturnType<typeof useSelection<Listed>>;
  grid: (items: Entry[]) => React.ReactNode;
};
function FolderGroup({
  tile,
  connect,
  folder,
  visible,
  busy,
  saved,
  selected,
  grid,
  setRefreshing,
}: LinkedProps) {
  const [expanded, expand] = useState(true);
  const [menu, showMenu] = useState(false);
  const [loading, setLoading] = useState(false);
  const refreshTask = useRef<AbortController>(null);
  useEffect(() => () => refreshTask.current?.abort(), []);
  const [error, setError] = useState("");
  const directory = useRef<HTMLInputElement>(null);
  const events = useLongPress();
  // Keep the scan and its result across tab changes without rendering hidden thumbnails.
  if (!visible) return null;
  const eligible = folder.photos.filter((item) => !saved(item));
  const all = eligible.every((item) => selected.values.has(item));
  const manual = folder.refresh !== "rescan";
  async function refresh(files?: FileList | null) {
    setError("");
    const task = new AbortController();
    refreshTask.current = task;
    setRefreshing(true);
    setLoading(true);
    try {
      const replacement =
        files && folder.refresh !== "rescan" ? deviceFolder(files, folder.refresh) : undefined;
      if (replacement && replacement.root.name !== folder.root.name)
        throw Error("Choose the same folder to refresh it.");
      const next = await refreshFolder(folder, replacement, task.signal);
      if (task.signal.aborted) next.disconnect();
      else connect(next, folder);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRefreshing(false);
      setLoading(false);
    }
  }
  const name = folder.root.name;
  return (
    <section className="linkedGroup">
      <div className="folderLine">
        <button
          className="pickerSection"
          aria-expanded={expanded}
          {...events(
            () => expand(!expanded),
            tile || busy || loading ? undefined : () => showMenu(true),
          )}
        >
          <FolderOpen />
          <span>{name}</span>
          <small>{folder.photos.length}</small>
          <ChevronDown />
        </button>
        {!tile && (
          <Menu.Root modal={false} open={menu} onOpenChange={showMenu}>
            <Menu.Trigger aria-label={"Options for " + name} disabled={busy || loading}>
              <Ellipsis />
            </Menu.Trigger>
            <Menu.Content className="folderMenu" align="end" collisionPadding={12} sideOffset={2}>
              <Menu.Item disabled={!eligible.length} onSelect={() => selected.toggle(eligible)}>
                <CheckCheck />
                {!eligible.length
                  ? "All added"
                  : all
                    ? "Deselect all"
                    : "Select all " + eligible.length + " remaining"}
              </Menu.Item>
              <Menu.Item onSelect={() => (manual ? directory.current?.click() : refresh())}>
                <RefreshCw />
                {folder.refresh === "files" ? "Reselect photos" : "Refresh folder"}
              </Menu.Item>
              <Menu.Item className="danger" onSelect={() => connect(null, folder)}>
                <Unlink />
                Unlink folder
              </Menu.Item>
            </Menu.Content>
          </Menu.Root>
        )}
      </div>
      {manual && !tile && (
        <input
          hidden
          type="file"
          multiple
          {...(folder.refresh === "files" ? { accept: imageAccept } : { webkitdirectory: "" })}
          ref={directory}
          onChange={(e) => {
            if (e.target.files?.length) void refresh(e.target.files);
            e.target.value = "";
          }}
        />
      )}
      {loading && <small role="status">Refreshing…</small>}
      {error && <p role="alert">{error}</p>}
      {expanded && (
        <>
          {folder.unreadable && <p role="alert">Some files could not be read.</p>}
          {!folder.photos.length && <p>No accessible photos found.</p>}
          {grid(
            folder.photos.map((item) => {
              const photo = saved(item);
              return {
                item,
                saved: photo,
                action: tile ? "Use" : photo ? "Added" : "Select",
                disabled: busy || loading || (!tile && !!photo),
                checked: !tile && !photo ? selected.values.has(item) : undefined,
                press: () => (tile ? tile.pick(photo ?? item) : selected.toggle([item])),
              };
            }),
          )}
        </>
      )}
    </section>
  );
}

export function PhotoPicker({
  project,
  tile,
  folders,
  connect,
  uploads,
  deleting,
  remove,
  wedge,
}: PickerProps) {
  const items = projectPhotos(project);
  const [tab, setTab] = useState<Tab>(() => {
    const initial = !items.length && folders.length ? "linked" : "project";
    try {
      return (localStorage.getItem(tabKey) ?? initial) === "linked" ? "linked" : "project";
    } catch {
      return initial;
    }
  });
  const [selected, select] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [confirm, ask] = useState(false);
  const expandedFaces = useSelection<number>();
  const item = items.find((t) => key(t) === selected);
  const projectSelection = useSelection<string>(),
    linkedSelection = useSelection<Listed>();
  const [refreshing, setRefreshing] = useState(false);
  const busy = uploads.busy || deleting || refreshing;
  const byPhoto = useMemo(() => {
    const map = new Map<string, number[]>();
    project.faces.forEach((face, index) => {
      for (const tile of face.tiles) {
        const ref = tile.empty ? tile.unavailable : tile;
        if (!ref) continue;
        const id = key(ref),
          indices = map.get(id);
        if (!indices) map.set(id, [index]);
        else if (indices.at(-1) !== index) indices.push(index);
      }
    });
    return map;
  }, [project.faces]);
  const usage = (photo: PhotoRef) => byPhoto.get(key(photo)) ?? [];
  const chosen = item ? [item] : items.filter((photo) => projectSelection.values.has(key(photo)));
  const unused = items.filter((photo) => !usage(photo).length);
  const local = new Map(items.map((item) => [key(item), item]));
  const hashes = new Map<string, PhotoRef>();
  for (const item of items) {
    if (item.hash) hashes.set(item.hash, item);
    if (item.id !== undefined && item.sourceHash) hashes.set(item.sourceHash, item);
  }
  const missing = missingKeys(project);
  const saved = (photo: Listed) => {
    const match = photo.savedId
      ? local.get(photo.savedId)
      : photo.hash
        ? hashes.get(photo.hash)
        : undefined;
    return match && !missing.has(key(match)) ? match : undefined;
  };
  const updateFolder: Connect = (next, previous) => {
    if (previous)
      linkedSelection.set((current) => {
        const remaining = new Set([...current].filter((item) => item.source.id !== previous.id));
        if (next) {
          for (const item of next.photos)
            if (previous.photos.some((old) => current.has(old) && sameEntry(old, item)))
              remaining.add(item);
        }
        return remaining;
      });
    connect(next, previous);
  };
  const imports = folders.flatMap((folder) =>
    folder.photos.filter((item) => linkedSelection.values.has(item) && !saved(item)),
  );
  const grid = (entries: Entry[]) => (
    <PhotoGrid entries={entries} usage={byPhoto} activeCount={project.n} />
  );
  const stop = () => {
    setSelecting(false);
    projectSelection.set(new Set());
  };
  const start = (id?: string) => {
    setSelecting(true);
    projectSelection.set(new Set(id ? [id] : []));
  };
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
            stop();
            ask(false);
          }}
        >
          Delete from project
        </button>
      </div>
    </div>
  );

  function detail(item: PhotoRef) {
    const used = usage(item);
    const active = used.filter((i) => i < project.n),
      inactive = used.filter((i) => i >= project.n);
    return (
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
    );
  }
  function changeTab(next: string) {
    const value = next === "linked" ? "linked" : "project";
    setTab(value);
    stop();
    ask(false);
    try {
      localStorage.setItem(tabKey, value);
    } catch {
      /* Storage may be full. */
    }
  }
  return (
    <Tabs.Root value={tab} onValueChange={changeTab} className="picker">
      {item && detail(item)}
      <div hidden={!!item} className="pickerMain">
        <Tabs.List className="pickerTabs" aria-label="Photo sources">
          <Tabs.Trigger value="project" disabled={deleting}>
            Project photos
          </Tabs.Trigger>
          <Tabs.Trigger value="linked" disabled={deleting}>
            <Link2 />
            Linked folders
          </Tabs.Trigger>
        </Tabs.List>
        {tile && <small className="pickerHint">{tile.label}</small>}
        <Tabs.Content value="project">
          <div className="pickerScroll">
            <div className="galleryBar">
              {confirm
                ? confirmation
                : selecting && (
                    <>
                      <div className="between galleryTools">
                        <strong aria-live="polite">{chosen.length} selected</strong>
                        <button onClick={stop}>Cancel</button>
                      </div>
                      <div className="bulkChoices">
                        <button onClick={() => projectSelection.set(new Set(items.map(key)))}>
                          Select all
                        </button>
                        <button
                          disabled={!unused.length}
                          onClick={() => projectSelection.set(new Set(unused.map(key)))}
                        >
                          Select all unused
                        </button>
                      </div>
                    </>
                  )}
            </div>
            <div className="allGroup">
              <details open>
                <summary>
                  <ChevronDown />
                  <span>
                    {items.length} {items.length === 1 ? "photo" : "photos"}
                  </span>
                </summary>
                {!items.length && <p>Photos you add or place on a tile appear here.</p>}
                {grid(
                  items.map((photo) => ({
                    item: photo,
                    saved: photo,
                    action: tile ? "Use" : selecting ? "Select" : "Preview",
                    disabled: confirm,
                    checked: selecting ? projectSelection.values.has(key(photo)) : undefined,
                    press: () =>
                      tile
                        ? tile.pick(photo)
                        : selecting
                          ? projectSelection.toggle([key(photo)])
                          : select(key(photo)),
                    hold: tile || selecting ? undefined : () => start(key(photo)),
                  })),
                )}
              </details>
              {!tile && items.length > 0 && !selecting && !confirm && (
                <button className="startSelection" onClick={() => start()}>
                  Select
                </button>
              )}
            </div>
            {!selecting &&
              project.faces.map((face, j) => {
                if (!face.tiles.some((t) => !t.empty)) return null;
                return (
                  <details
                    key={j}
                    className="cropGroup"
                    onToggle={(e) => {
                      const open = e.currentTarget.open;
                      expandedFaces.set((prev) => {
                        const next = new Set(prev);
                        if (open) next.add(j);
                        else next.delete(j);
                        return next;
                      });
                    }}
                  >
                    <summary>
                      <ChevronDown />
                      {faceName(j)}{" "}
                      <small>
                        {j >= project.n ? "Inactive · " : ""}
                        {face.tiles.filter((t) => !t.empty).length} tiles
                      </small>
                    </summary>
                    <div className="reuse">
                      {expandedFaces.values.has(j) &&
                        face.tiles.map((t, k) =>
                          t.empty ? null : (
                            <button
                              key={k}
                              aria-label={
                                (tile ? "Copy" : "Preview") +
                                " face " +
                                faceLetter(j) +
                                " triangle " +
                                (k + 1)
                              }
                              onClick={() => (tile ? tile.copy(t, k) : select(key(t)))}
                            >
                              {wedge(t, k)}
                              <span>{k + 1}</span>
                            </button>
                          ),
                        )}
                    </div>
                  </details>
                );
              })}
          </div>
          {!confirm && (
            <div className="pickerFooter">
              {selecting ? (
                <button
                  aria-label="Delete selected photos"
                  className="danger"
                  disabled={busy || !chosen.length}
                  onClick={() => ask(true)}
                >
                  <Trash2 />
                  Delete {chosen.length || ""} from project
                </button>
              ) : (
                <label className="localPhoto">
                  <ImagePlus />
                  {tile ? "Choose from device" : "Add photos from device"}
                  <input
                    type="file"
                    accept={imageAccept}
                    multiple={!tile}
                    aria-label={tile ? "Choose from device" : "Add photos from device"}
                    onChange={(e) => {
                      const files = e.target.files;
                      if (files?.length) {
                        if (tile) tile.pick(files[0]);
                        else uploads.upload(files);
                      }
                      e.target.value = "";
                    }}
                  />
                </label>
              )}
            </div>
          )}
        </Tabs.Content>
        <Tabs.Content value="linked" forceMount>
          <div className="pickerScroll">
            {!tile && <ConnectFolder connect={connect} label="Link folder" />}
            <small className="pickerHint">
              {!folders.length && tile
                ? "Link a folder in Project photos to see its photos here."
                : "Only photos you add or use are saved in this project."}
            </small>
            {folders.map((folder) => (
              <FolderGroup
                key={folder.id}
                visible={tab === "linked"}
                connect={updateFolder}
                {...{ folder, busy, saved, tile, grid, setRefreshing }}
                selected={linkedSelection}
              />
            ))}
          </div>
          {!tile && folders.length > 0 && (
            <div className="pickerFooter">
              <button
                className="primary"
                disabled={!imports.length || busy}
                onClick={async () => {
                  await uploads.add(imports);
                  linkedSelection.set(new Set(imports.filter((photo) => !photo.savedId)));
                }}
              >
                <ImagePlus />
                {uploads.busy ? "Adding…" : "Add to project (" + imports.length + ")"}
              </button>
            </div>
          )}
        </Tabs.Content>
      </div>
    </Tabs.Root>
  );
}
