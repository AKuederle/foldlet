import { useSyncExternalStore } from "react";
import { storageBlocked, blockedMessage } from "./projects";
import { downloadFile } from "./download";
import type { Project, Restore } from "./domain";
import { useState, useEffect, useRef } from "react";
import { Share2, Download, FolderOpen, HardDrive, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { makeBackup, restoreBackup } from "./backup";

export function ProjectCopies({
  project,
  open,
  disabled,
}: {
  project?: Project;
  open: Restore;
  disabled?: boolean;
}) {
  type Mode = "" | "Open project" | "Save a copy";
  const [mode, setMode] = useState<Mode>("");
  const [backup, prepare] = useState<{ project: Project; file: File } | null>(null);
  const prepared = backup && backup.project === project ? backup.file : null;
  const blocked = useSyncExternalStore(storageBlocked.subscribe, storageBlocked.get);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [message, report] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const task = useRef<AbortController>(null);
  useEffect(() => () => task.current?.abort(), []);
  function reset(next: Mode = "") {
    task.current?.abort();
    prepare(null);
    setMode(next);
    fail("");
    report("");
    wait(false);
  }
  async function run(action: (signal: AbortSignal) => Promise<string | void>) {
    task.current?.abort();
    const controller = new AbortController();
    task.current = controller;
    wait(true);
    fail("");
    try {
      const result = await action(controller.signal);
      if (result && !controller.signal.aborted) {
        reset();
        report(result);
      }
    } catch (e) {
      if (!controller.signal.aborted)
        fail(e instanceof Error ? e.message : "Could not transfer project.");
    } finally {
      if (!controller.signal.aborted) wait(false);
    }
  }
  const saving = mode === "Save a copy" && project !== undefined;
  async function device(signal: AbortSignal) {
    if (!saving) return;
    const file = prepared ?? (await makeBackup(project, signal));
    signal.throwIfAborted();
    downloadFile(file, file.name);
    return "Download requested. Check your downloads for " + file.name;
  }

  const supportsSharing =
    typeof navigator.share === "function" && typeof navigator.canShare === "function";
  async function prepareShare(signal: AbortSignal) {
    if (!saving) return;
    const file = await makeBackup(project, signal);
    if (!signal.aborted) prepare({ project, file });
  }

  // Building a large backup can outlast the browser's user activation.
  // Invoke share directly from a fresh tap with the completed file.
  async function share() {
    if (!prepared) return;
    try {
      await navigator.share({ files: [prepared] });
      return "Check the destination app to confirm your copy was saved.";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      throw error;
    }
  }

  return (
    <div className="folderChoice">
      {!mode ? (
        <>
          {project && (
            <Button variant="outline" disabled={disabled} onClick={() => reset("Save a copy")}>
              <Download />
              Save a copy
            </Button>
          )}
          <Button variant="outline" disabled={disabled} onClick={() => reset("Open project")}>
            <FolderOpen />
            Open project
          </Button>
          {message && <small role="status">{message}</small>}
        </>
      ) : (
        <>
          <div className="between">
            <strong>{mode}</strong>
            <Button variant="ghost" aria-label="Cancel transfer" onClick={() => reset()}>
              <X />
            </Button>
          </div>
          <small>
            {saving
              ? "Includes all project photos and inactive faces. Anyone with the file can view them."
              : "Open a .fotoflex file as a separate local project."}
          </small>
          {!saving && (
            <input
              hidden
              ref={input}
              type="file"
              accept=".fotoflex"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) run((signal) => restoreBackup(file, signal, open));
              }}
            />
          )}
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => (saving ? run(device) : input.current!.click())}
          >
            <HardDrive />
            Device
          </Button>
          {saving &&
            (supportsSharing && !prepared ? (
              <Button variant="outline" disabled={busy} onClick={() => run(prepareShare)}>
                <Share2 /> Prepare to share
              </Button>
            ) : prepared && navigator.canShare({ files: [prepared] }) ? (
              <Button disabled={busy} onClick={() => run(share)}>
                <Share2 /> Share file
              </Button>
            ) : (
              <small>
                To share this copy, download it with Device and share it from your files.
              </small>
            ))}
          {busy && <small role="status">{blocked && !project ? blockedMessage : "Working…"}</small>}
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </div>
  );
}
