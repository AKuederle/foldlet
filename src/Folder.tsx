import type { Connect, Source, Listed, PhotoEntry, ArchiveEntry } from "./sources";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Cloud, FolderOpen, HardDrive, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { configured, connectDrive, loadGoogle } from "./drive";
import { deviceFolder, pickDirectory, nextcloud } from "./sources";

export function ConnectFolder({ connect }: { connect: Connect }) {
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
    setMode(mode);
  }
  async function run(action: (signal: AbortSignal) => Source | Promise<Source | void>) {
    const controller = new AbortController();
    task.current = controller;
    wait(true);
    fail("");
    try {
      const result = await action(controller.signal);
      if (controller.signal.aborted) return;
      if (result) connect(result);
      else setMode("ready");
    } catch (error) {
      if (!controller.signal.aborted) fail(error instanceof Error ? error.message : String(error));
    } finally {
      if (!controller.signal.aborted) wait(false);
    }
  }
  if (!mode)
    return (
      <Button variant="outline" className="connectFolder" onClick={() => change("sources")}>
        <FolderOpen />
        Connect folder
      </Button>
    );
  return (
    <div className="folderChoice">
      <div className="between">
        <strong>Connect folder</strong>
        <Button variant="ghost" aria-label="Cancel connection" onClick={() => change("")}>
          <X />
        </Button>
      </div>
      {mode === "sources" ? (
        <>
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
                  autoComplete="off"
                  spellCheck="false"
                  placeholder="https://cloud.example/s/…"
                  ref={input}
                />
              </label>
              <small>
                Use a share without a password. The server must allow cross-origin access.
              </small>
              <Button onClick={() => run(() => nextcloud(input.current!.value.trim()))}>
                Connect Nextcloud
              </Button>
            </>
          ) : !configured ? (
            <p>
              Google Drive is not configured on this site. Download photos and use Device folder.
            </p>
          ) : (
            <Button disabled={busy || mode !== "ready"} onClick={() => run(connectDrive)}>
              {busy ? "Connecting…" : "Continue with Google"}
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

export function FolderBrowser<T extends PhotoEntry | ArchiveEntry>({
  folder,
  connect,
  children,
}: {
  folder: Source<T>;
  connect: (folder: Source<T> | null) => void;
  children: (items: Listed<T>[]) => React.ReactNode;
}) {
  const [path, navigate] = useState([folder.root]);
  const [error, fail] = useState("");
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
      {folder.choose && (
        <>
          <small>Only photos shared with this app may appear.</small>
          <Button
            variant="outline"
            onClick={async () => {
              try {
                const next = await folder.choose!(folder.signal, current.key);
                if (!folder.signal.aborted) connect(next);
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
          query.data
            .filter((item): item is T => !item.folder && !item.unreadable)
            .map((item) => ({ ...item, revision: query.dataUpdatedAt, source: folder })),
        )}
    </div>
  );
}
