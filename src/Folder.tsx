import * as Effect from "effect/Effect";
import * as Either from "effect/Either";
import { runtime } from "./runtime";
import { FolderPicker, type Picker } from "./folderPicker";
import type { Connect, PhotoFolder } from "./sources";
import { observable } from "./observable";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { FolderOpen, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { deviceFolder, nativeFolder, scanFolder } from "./sources";

export function useFolders() {
  // A refresh may finish while another project is decoding. Even an older
  // navigation callback must disconnect the latest replacement source.
  const [registry] = useState(() => observable<PhotoFolder[]>([]));
  const folders = useSyncExternalStore(registry.subscribe, registry.get);
  const connect: Connect = (next, previous) => {
    const current = registry.get();
    if (previous && !current.includes(previous)) {
      next?.disconnect();
      return;
    }
    previous?.disconnect();
    if (previous) {
      registry.set(
        current.flatMap((folder) => (folder === previous ? (next ? [next] : []) : [folder])),
      );
    } else if (next) registry.set([...current, next]);
  };
  function reset(next: PhotoFolder[] = []) {
    registry.get().forEach((folder) => folder.disconnect());
    registry.set(next);
  }
  return { folders, connect, reset, refresh: () => registry.set(registry.get().slice()) };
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
  const [error, fail] = useState("");
  const [alternative, setAlternative] = useState<Picker>();
  const [busy, wait] = useState(false);
  const task = useRef<AbortController>(null);
  useEffect(() => () => task.current?.abort(), []);
  function stop() {
    task.current?.abort();
    setAlternative("files");
    wait(false);
    onBusy?.(false);
  }
  async function run(method?: Picker) {
    const controller = new AbortController();
    task.current = controller;
    wait(true);
    onBusy?.(true);
    fail("");
    setAlternative(undefined);
    try {
      const result = await runtime.runPromise(
        Effect.either(Effect.flatMap(FolderPicker, (picker) => picker.pick(method))),
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      if (Either.isLeft(result)) {
        const { reason, next } = result.left;
        if (reason === "cancelled") setAlternative(next);
        else {
          const message =
            reason === "denied" ? "The browser blocked access." : "The picker couldn’t open.";
          fail(
            message +
              (next === "directory"
                ? " Try again to use another folder picker."
                : next === "files"
                  ? " Try again to select individual photos."
                  : " Check your browser settings."),
          );
        }
        return;
      }
      const selected = result.right;
      const source =
        selected.kind === "native"
          ? nativeFolder(selected.handle)
          : deviceFolder(selected.files, selected.kind);
      const folder = await scanFolder(source, controller.signal);
      if (controller.signal.aborted) folder.disconnect();
      else connect(folder);
    } catch (error) {
      if (!controller.signal.aborted) fail(error instanceof Error ? error.message : String(error));
    } finally {
      if (!controller.signal.aborted) {
        wait(false);
        onBusy?.(false);
      }
    }
  }
  return (
    <div className="folderChoice">
      {busy ? (
        <div className="between">
          <span role="status">Connecting…</span>
          <Button variant="ghost" aria-label="Cancel connection" onClick={stop}>
            <X />
          </Button>
        </div>
      ) : (
        <>
          <Button variant="outline" className="connectFolder" onClick={() => run()}>
            <FolderOpen />
            {label}
          </Button>
          {alternative && (
            <Button variant="ghost" onClick={() => run(alternative)}>
              {alternative === "directory"
                ? "Choose folder another way"
                : "Select individual photos"}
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
