import type { Connect, Source, PhotoFolder } from "./sources";
import { useEffect, useRef, useState } from "react";
import { FolderOpen, HardDrive, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { deviceFolder, pickDirectory, scanFolder } from "./sources";

export function useFolders() {
  const [folders, setFolders] = useState<PhotoFolder[]>([]);
  const connect: Connect = (next, previous) => {
    if (previous?.signal.aborted) {
      next?.disconnect();
      return;
    }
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
  const [expanded, setExpanded] = useState(false);
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const task = useRef<AbortController>(null);
  useEffect(() => () => task.current?.abort(), []);
  function change(open: boolean) {
    task.current?.abort();
    fail("");
    wait(false);
    onBusy?.(false);
    setExpanded(open);
  }
  async function run(action: () => Source | Promise<Source>) {
    const controller = new AbortController();
    task.current = controller;
    wait(true);
    onBusy?.(true);
    fail("");
    try {
      const folder = await scanFolder(await action(), controller.signal);
      if (controller.signal.aborted) folder.disconnect();
      else {
        connect(folder);
        setExpanded(false);
      }
    } catch (error) {
      if (!controller.signal.aborted) fail(error instanceof Error ? error.message : String(error));
    } finally {
      if (!controller.signal.aborted) {
        wait(false);
        onBusy?.(false);
      }
    }
  }
  if (!expanded)
    return (
      <Button variant="outline" className="connectFolder" onClick={() => change(true)}>
        <FolderOpen />
        {label}
      </Button>
    );
  return (
    <div className="folderChoice">
      <div className="between">
        <strong>{label}</strong>
        <Button variant="ghost" aria-label="Cancel connection" onClick={() => change(false)}>
          <X />
        </Button>
      </div>
      {busy && <p role="status">Connecting…</p>}
      {!busy && (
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
  return (
    <div className="folderBrowser">
      <FolderHeader folder={folder} clear={() => connect(null, folder)} />
      <strong>
        {folder.root.name} · {folder.photos.length}{" "}
        {folder.photos.length === 1 ? "photo" : "photos"}
      </strong>
      {folder.unreadable && <p role="alert">Some files could not be read.</p>}
      {!folder.photos.length && <p>No accessible photos found.</p>}
      {children}
    </div>
  );
}
