import type { WorkspaceProject, Project, Variant, Restore } from "./domain";
import type { PhotoFolder } from "./sources";
export type Start = (project: WorkspaceProject, files: File[], folder: PhotoFolder | null) => void;
import { ProjectCopies } from "./ProjectCopies";
import { ConnectFolder, FolderHeader } from "./Folder";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ArrowLeft, Check, ImagePlus, LockKeyhole, Plus, X } from "lucide-react";
import { create, example, imageFiles, restoreFaces } from "./projects";
import { draw } from "./render";
import { Thumbnail } from "./Library";
import { evictFiles, previewId } from "./thumbnails";

function Sample({ open }: { open: (project: WorkspaceProject) => void }) {
  const [project] = useState(example);
  const fan = useRef<HTMLDivElement>(null);
  const ready = useRef<Project | null>(null);
  useEffect(() => {
    let active = true;
    let failed = false;
    restoreFaces(project.faces, () => {
      failed = true;
    }).then((faces) => {
      if (!active) return;
      faces
        .slice(0, 3)
        .forEach((face, i) => draw(fan.current!.querySelectorAll("canvas")[i], face, true));
      if (!failed) ready.current = { ...project, faces };
    });
    return () => {
      active = false;
    };
  }, [project]);
  return (
    <>
      <div className="sampleFan" ref={fan} aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <canvas key={i} width="460" height="400" />
        ))}
      </div>
      <h1>Make a photo flexagon</h1>
      <p>Fold a paper hexagon to reveal hidden pictures. Try it in 3D before you print.</p>
      <button className="setupPrimary" onClick={() => open(ready.current ?? project)}>
        Open example
      </button>
    </>
  );
}

export function Setup({
  brand,
  cancel,
  start,
  restore,
}: {
  brand?: React.ReactNode;
  cancel?: () => void;
  start: Start;
  restore?: Restore;
}) {
  const [step, go] = useState(0);
  const [name, setName] = useState("");
  const [n, setN] = useState<Variant>(3);
  const [files, setFiles] = useState<File[]>([]);

  const [connecting, setConnecting] = useState(false);
  const [folder, setFolder] = useState<PhotoFolder | null>(null);
  const transferred = useRef(false);
  const releaseFiles = useEffectEvent(() => {
    evictFiles(files);
    if (!transferred.current) folder?.disconnect();
  });
  useEffect(() => () => releaseFiles(), []);
  const [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null),
    title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, [step]);
  function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const list = imageFiles(e.target.files);
    e.target.value = "";
    setError(list.length ? "" : "No images found. Try another selection.");
    if (!list.length) return;
    setFiles((prev) => [...prev, ...list]);
  }
  return (
    <div className="setup">
      <div className="setupTop">
        {step === 0 ? (
          (brand ?? <strong>New project</strong>)
        ) : (
          <>
            <button
              aria-label="Back"
              onClick={() => {
                setConnecting(false);
                go(step - 1);
              }}
            >
              <ArrowLeft />
            </button>
            <span>Step {step} of 2</span>
          </>
        )}
        {cancel && (
          <button aria-label="Cancel setup" onClick={cancel}>
            <X />
          </button>
        )}
      </div>
      {step === 0 ? (
        <>
          <Sample open={(p) => start(p, [], null)} />
          <button className="setupSecondary" onClick={() => go(1)}>
            <Plus />
            Start blank
          </button>
          {restore && <ProjectCopies open={restore} />}
        </>
      ) : (
        <>
          <h1 tabIndex={-1} ref={title}>
            {step === 1 ? "Set up your project" : "Add photos"}
          </h1>
          {step === 1 ? (
            <>
              <label className="setupName">
                Project name
                <input
                  maxLength={60}
                  placeholder="My flexagon"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) go(2);
                  }}
                />
              </label>
              <fieldset>
                <legend>Flexagon type</legend>
                {([3, 4, 6] as const).map((k, i) => (
                  <label key={k}>
                    <input
                      type="radio"
                      name="variant"
                      value={k}
                      checked={n === k}
                      onChange={() => setN(k)}
                    />
                    <span>{["Tri", "Tetra", "Hexa"][i]}-hexaflexagon</span>
                    <small>{k} faces</small>
                  </label>
                ))}
              </fieldset>
              <button className="setupPrimary" onClick={() => go(2)}>
                Continue
              </button>
            </>
          ) : (
            <>
              <p>
                Choose photos for {name.trim() || "My flexagon"}. You’ll place them in the editor.
              </p>
              <input
                hidden
                ref={picker}
                type="file"
                multiple
                accept="image/*"
                onChange={(e) => pick(e)}
              />
              <button className="setupSecondary" onClick={() => picker.current!.click()}>
                <ImagePlus />
                Choose photos
              </button>
              <small className="photoNote">
                This step is optional. You can add more photos later.
              </small>
              {files.length > 0 && (
                <div className="chosenFiles">
                  {files.map((file) => (
                    <button
                      key={previewId({ file })}
                      aria-label={"Remove " + file.name}
                      onClick={() => {
                        evictFiles([file]);
                        setFiles(files.filter((entry) => entry !== file));
                      }}
                    >
                      <Thumbnail item={{ file, name: file.name }} />
                      <X />
                    </button>
                  ))}
                </div>
              )}
              <div className="setupFolder">
                {folder ? (
                  <>
                    <FolderHeader
                      folder={folder}
                      clear={() => {
                        folder.disconnect();
                        setFolder(null);
                      }}
                    />
                    <strong>
                      {folder.root.name} · {folder.photos.length}
                    </strong>
                    {folder.unreadable && (
                      <p role="alert">Some files or folders could not be read.</p>
                    )}
                  </>
                ) : (
                  <ConnectFolder connect={setFolder} onBusy={setConnecting} />
                )}
                <small>
                  Connect up to 100 photos, including subfolders. Only photos you place on a tile
                  are saved.
                </small>
              </div>
              {error && <p role="alert">{error}</p>}
              <button
                className="setupPrimary"
                disabled={connecting}
                onClick={() => {
                  transferred.current = true;
                  start(create(name.trim() || "My flexagon", n), files, folder);
                }}
              >
                <Check />
                Create project
              </button>
            </>
          )}
        </>
      )}
      <small className="setupPrivacy">
        <LockKeyhole />
        Photos stay on this device
      </small>
    </div>
  );
}
