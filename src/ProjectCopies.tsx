import { useAtom } from "@tanstack/react-store";
import { storageBlocked, blockedMessage } from "./projects";
import { downloadFile } from "./download";
import type { Project, Restore } from "./domain";
import { useState, useEffect, useRef } from "react";
import { Cloud, Download, FolderOpen, HardDrive, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { configured, loadGoogle, openDriveProject, saveDriveProject } from "./drive";
import { projectShare } from "./sources";
import { FolderBrowser } from "./Folder";
import { makeBackup, maxBytes, restoreBackup } from "./backup";

async function readResponse(response: Response) {
  if (!response.body) throw Error("Empty project response");
  const reader = response.body.getReader();
  const parts: BlobPart[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) return new Blob(parts);
    if ((size += value.length) > maxBytes) {
      await reader.cancel();
      throw Error("This project exceeds the 256 MiB backup limit.");
    }
    parts.push(value);
  }
}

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
  const [provider, select] = useState<"" | "nextcloud" | "google" | "ready">("");
  const [blocked] = useAtom(storageBlocked);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [message, report] = useState("");
  const [folder, setFolder] = useState<ReturnType<typeof projectShare> | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const link = useRef<HTMLInputElement>(null);
  const task = useRef<AbortController>(null);
  useEffect(() => () => task.current?.abort(), []);
  useEffect(() => () => folder?.disconnect(), [folder]);

  function reset(next: Mode = "") {
    task.current?.abort();
    setFolder(null);
    setMode(next);
    select("");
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
    const file = await makeBackup(project, signal);
    downloadFile(file, file.name);
    return "Download requested. Check your downloads for " + file.name;
  }
  async function google(signal: AbortSignal) {
    if (saving) {
      const file = await saveDriveProject(signal, () => makeBackup(project, signal));
      return "Saved to My Drive as " + file.name;
    }
    const response = await openDriveProject(signal);
    await restoreBackup(await readResponse(response), signal, open);
  }
  async function share(signal: AbortSignal) {
    const source = projectShare(link.current!.value.trim());
    if (!saving) {
      setFolder(source);
      return;
    }
    const file = await makeBackup(project, signal);
    await source.upload(file, signal);
    return "Saved to Nextcloud as " + file.name;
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
          {!provider ? (
            <>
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
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  select("google");
                  if (configured)
                    run(async (signal) => {
                      await loadGoogle();
                      if (!signal.aborted) select("ready");
                    });
                }}
              >
                <Cloud />
                Google Drive
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => select("nextcloud")}>
                <Cloud />
                Nextcloud
              </Button>
            </>
          ) : provider === "nextcloud" ? (
            <>
              <small>
                {saving
                  ? "Use a public folder with upload permission. Read-only shares cannot save copies."
                  : "Use a readable public folder. Upload-only shares cannot list or open projects."}{" "}
                Use a link without a password.
              </small>
              {folder ? (
                <FolderBrowser folder={folder} connect={() => reset("Open project")}>
                  {(items) =>
                    items.map((item) => (
                      <Button
                        variant="outline"
                        key={item.key}
                        disabled={busy}
                        onClick={() =>
                          run(async (signal) => {
                            const response = await item.read(signal);
                            await restoreBackup(await readResponse(response), signal, open);
                          })
                        }
                      >
                        {item.name}
                      </Button>
                    ))
                  }
                </FolderBrowser>
              ) : (
                <>
                  <label>
                    Public folder link
                    <input
                      disabled={busy}
                      type="url"
                      autoComplete="off"
                      spellCheck="false"
                      ref={link}
                    />
                  </label>
                  <Button disabled={busy} onClick={() => run(share)}>
                    {saving ? "Save to Nextcloud" : "Browse Nextcloud"}
                  </Button>
                </>
              )}
            </>
          ) : !configured ? (
            <p>Google Drive is not configured on this site.</p>
          ) : (
            <Button disabled={busy || provider !== "ready"} onClick={() => run(google)}>
              Continue with Google
            </Button>
          )}
          {busy && <small role="status">{blocked && !project ? blockedMessage : "Working…"}</small>}
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </div>
  );
}
