import type { Connect, Source, PhotoFolder, ArchiveEntry } from "./sources";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Cloud, FolderOpen, HardDrive, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { configured, connectDrive, loadGoogle } from "./drive";
import { deviceFolder, pickDirectory, nextcloud, scanFolder } from "./sources";

export function useFolders() {
  const [folders, setFolders] = useState<PhotoFolder[]>([]);
  const connect: Connect = (next, previous) => {
    previous?.disconnect();
    setFolders((current) =>
      previous
        ? current.flatMap((folder) => (folder === previous ? (next ? [next] : []) : [folder]))
        : next
          ? [...current, next]
          : current,
    );
  };
  function reset(next: PhotoFolder[] = []) {
    folders.forEach((folder) => folder.disconnect());
    setFolders(next);
  }
  return { folders, connect, reset, refresh: () => setFolders((current) => current.slice()) };
}

export function ConnectFolder({
  connect,
  onBusy,
  label = "Connect folder",
}: {
  connect: Connect;
  onBusy?: (busy: boolean) => void;
  label?: string;
}) {
  type Mode = "" | "sources" | "google" | "nextcloud" | "ready";
  const [mode, setMode] = useState<Mode>("");
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const task = useRef<AbortController>(null);
  useEffect(() => () => task.current?.abort(), []);
  function change(mode: Mode) {
    task.current?.abort();
    fail("");
    wait(false);
    onBusy?.(false);
    setMode(mode);
  }
  async function run(action: (signal: AbortSignal) => Source | Promise<Source | void>) {
    const controller = new AbortController();
    task.current = controller;
    wait(true);
    onBusy?.(true);
    fail("");
    try {
      const result = await action(controller.signal);
      if (result) {
        connect(await scanFolder(result, controller.signal));
        setMode("");
      } else if (!controller.signal.aborted) setMode("ready");
    } catch (error) {
      if (!controller.signal.aborted) fail(error instanceof Error ? error.message : String(error));
    } finally {
      if (!controller.signal.aborted) {
        wait(false);
        onBusy?.(false);
      }
    }
  }
  if (!mode)
    return (
      <Button variant="outline" className="connectFolder" onClick={() => change("sources")}>
        <FolderOpen />
        {label}
      </Button>
    );
  return (
    <div className="folderChoice">
      <div className="between">
        <strong>{label}</strong>
        <Button variant="ghost" aria-label="Cancel connection" onClick={() => change("")}>
          <X />
        </Button>
      </div>
      {busy && <p role="status">Connecting…</p>}
      {busy && mode !== "nextcloud" ? null : mode === "sources" ? (
        <>
          <small>Up to 100 images, including subfolders.</small>
          <input
            hidden
            type="file"
            {...{ webkitdirectory: "" }}
            multiple
            ref={input}
            onChange={(event) => {
              run(() => deviceFolder(event.target.files));
              event.target.value = "";
            }}
          />
          <Button
            variant="outline"
            onClick={() =>
              typeof window.showDirectoryPicker === "function"
                ? run(pickDirectory)
                : input.current!.click()
            }
          >
            <HardDrive />
            Device folder
          </Button>
          {typeof window.showDirectoryPicker === "function" && (
            <Button variant="ghost" onClick={() => input.current!.click()}>
              Use directory input
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => {
              change("google");
              if (configured)
                run(async () => {
                  await loadGoogle();
                });
            }}
          >
            <Cloud />
            Google Drive
          </Button>
          <Button variant="outline" onClick={() => change("nextcloud")}>
            <Cloud />
            Nextcloud
          </Button>
        </>
      ) : (
        <>
          {mode === "nextcloud" ? (
            <>
              <label>
                Public folder link
                <input
                  type="url"
                  disabled={busy}
                  autoComplete="off"
                  spellCheck="false"
                  placeholder="https://cloud.example/s/…"
                  ref={input}
                />
              </label>
              <small>
                Use a share without a password. The server must allow cross-origin access.
              </small>
              <Button
                disabled={busy}
                onClick={() => run(() => nextcloud(input.current!.value.trim()))}
              >
                Connect Nextcloud
              </Button>
            </>
          ) : !configured ? (
            <p>
              Google Drive is not configured on this site. Download photos and use Device folder.
            </p>
          ) : (
            <Button disabled={busy || mode !== "ready"} onClick={() => run(connectDrive)}>
              Continue with Google
            </Button>
          )}
          <Button variant="ghost" disabled={busy} onClick={() => change("sources")}>
            <ArrowLeft />
            Other sources
          </Button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function FolderHeader({ folder, clear }: { folder: { label: string }; clear: () => void }) {
  return (
    <div className="between">
      <strong>{folder.label}</strong>
      <Button variant="ghost" title="Close folder" aria-label="Disconnect folder" onClick={clear}>
        <X />
      </Button>
    </div>
  );
}

export function ConnectedFolder({
  folder,
  connect,
  children,
}: {
  folder: PhotoFolder;
  connect: Connect;
  children?: React.ReactNode;
}) {
  const [error, fail] = useState("");
  return (
    <div className="folderBrowser">
      <FolderHeader folder={folder} clear={() => connect(null, folder)} />
      <strong>
        {folder.root.name} · {folder.photos.length}{" "}
        {folder.photos.length === 1 ? "photo" : "photos"}
      </strong>
      {folder.choose && (
        <>
          <small>Only photos shared with this app may appear.</small>
          <Button
            variant="outline"
            onClick={async () => {
              try {
                const next = await folder.choose!(folder.signal, folder.root.key);
                connect(await scanFolder(next, folder.signal));
              } catch (e) {
                fail(e instanceof Error ? e.message : String(e));
              }
            }}
          >
            Choose files in Drive
          </Button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {folder.unreadable && <p role="alert">Some files could not be read.</p>}
      {!folder.photos.length && <p>No accessible photos found.</p>}
      {children}
    </div>
  );
}

export function FolderBrowser({
  folder,
  connect,
  children,
}: {
  folder: Source<ArchiveEntry>;
  connect: (folder: Source<ArchiveEntry> | null) => void;
  children: (items: ArchiveEntry[]) => React.ReactNode;
}) {
  const [path, navigate] = useState([folder.root]);
  const current = path.at(-1)!;
  const query = useQuery({
    queryKey: ["folder", folder.id, current.key],
    queryFn: ({ signal }) => folder.list(current, signal),
    staleTime: 60000,
    retry: false,
    networkMode: "always",
  });
  return (
    <div className="folderBrowser">
      <FolderHeader folder={folder} clear={() => connect(null)} />
      {path.length > 1 && (
        <Button variant="ghost" onClick={() => navigate(path.slice(0, -1))}>
          <ArrowLeft />
          Up one level
        </Button>
      )}
      <strong>{current.name}</strong>
      {query.isPending && <p>Loading folder…</p>}
      {query.error && (
        <p role="alert">
          {query.error.message}{" "}
          <Button variant="outline" onClick={() => query.refetch()}>
            Retry
          </Button>
        </p>
      )}
      {query.data?.some((item) => item.unreadable) && (
        <p role="alert">
          Some files could not be read.{" "}
          <Button variant="outline" onClick={() => query.refetch()}>
            Retry
          </Button>
        </p>
      )}
      {query.data?.length === 0 && <p>No accessible files or folders here.</p>}
      {query.data
        ?.filter((item) => item.folder)
        .map((item) => (
          <Button variant="outline" key={item.key} onClick={() => navigate([...path, item])}>
            <FolderOpen />
            {item.name}
          </Button>
        ))}
      {query.data &&
        children(
          query.data.filter((item): item is ArchiveEntry => !item.folder && !item.unreadable),
        )}
    </div>
  );
}
