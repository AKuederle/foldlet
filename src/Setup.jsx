import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, FolderOpen, ImagePlus, LockKeyhole, Plus, X } from "lucide-react";
import { create, example, restoreFaces } from "./projects";
import { draw } from "./render";
import { Thumbnail } from "./Library";
import { evictFiles } from "./thumbnails";

function Sample({ open }) {
  const [project] = useState(example);
  const fan = useRef();
  const ready = useRef();
  useEffect(() => {
    let active = true;
    let failed = false;
    restoreFaces(project.faces, () => {
      failed = true;
    }).then((faces) => {
      if (!active) return;
      faces.slice(0, 3).forEach((face, i) => draw(fan.current.children[i], face, true));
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

export function Setup({ brand, cancel, start }) {
  const [step, go] = useState(0);
  const [name, setName] = useState("");
  const [n, setN] = useState(3);
  const [files, setFiles] = useState([]);
  const setupFiles = useRef(new Set());
  useEffect(() => () => evictFiles(setupFiles.current), []);
  const [folder, setFolder] = useState([]);
  const [error, setError] = useState("");
  const picker = useRef(),
    directory = useRef(),
    title = useRef();
  useEffect(() => {
    title.current?.focus();
  }, [step]);
  function pick(e, isFolder) {
    const list = Array.from(e.target.files).filter((f) => f.type.startsWith("image/"));
    e.target.value = "";
    setError(list.length ? "" : "No images found. Try another selection.");
    if (!list.length) return;
    if (isFolder) setFolder(list);
    else {
      for (const file of list) setupFiles.current.add(file);
      const additions = list.map((file) => ({ id: crypto.randomUUID(), file }));
      setFiles((prev) => [...prev, ...additions]);
    }
  }
  return (
    <div className="setup">
      <div className="setupTop">
        {step === 0 ? (
          (brand ?? <strong>New project</strong>)
        ) : (
          <>
            <button aria-label="Back" onClick={() => go(step - 1)}>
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
          <Sample open={(p) => start(p, [], [])} />
          <button className="setupSecondary" onClick={() => go(1)}>
            <Plus />
            Start blank
          </button>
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
                {[3, 4, 6].map((k, i) => (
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
                onChange={(e) => pick(e, false)}
              />
              <button className="setupSecondary" onClick={() => picker.current.click()}>
                <ImagePlus />
                Choose photos
              </button>
              <small className="photoNote">
                This step is optional. You can add more photos later.
              </small>
              {files.length > 0 && (
                <div className="chosenFiles">
                  {files.map((item) => (
                    <button
                      key={item.id}
                      aria-label={"Remove " + item.file.name}
                      onClick={() => {
                        setupFiles.current.delete(item.file);
                        evictFiles([item.file]);
                        setFiles(files.filter((entry) => entry !== item));
                      }}
                    >
                      <Thumbnail item={item} />
                      <X />
                    </button>
                  ))}
                </div>
              )}
              <div className="setupFolder">
                <input
                  hidden
                  ref={directory}
                  type="file"
                  webkitdirectory=""
                  multiple
                  onChange={(e) => pick(e, true)}
                />
                {folder.length ? (
                  <button
                    className="setupSecondary"
                    onClick={() => setFolder([])}
                    aria-label="Disconnect folder"
                  >
                    <FolderOpen />
                    <span>
                      {folder[0].webkitRelativePath.split("/")[0]} · {folder.length}
                    </span>
                    <X />
                  </button>
                ) : (
                  <button className="setupSecondary" onClick={() => directory.current.click()}>
                    <FolderOpen />
                    Connect folder
                  </button>
                )}
                <small>Browse a folder for this session. Only photos you place are saved.</small>
              </div>
              {error && <p role="alert">{error}</p>}
              <button
                className="setupPrimary"
                onClick={() =>
                  start(
                    create(name.trim() || "My flexagon", n),
                    files.map((item) => item.file),
                    folder,
                  )
                }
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
