import * as Effect from "effect/Effect";
import { imageAccept } from "./heic.ts";

export type Picker = "native" | "directory" | "files";
export type Selection =
  | { kind: "native"; handle: FileSystemDirectoryHandle }
  | { kind: "directory" | "files"; files: File[] };

type Failure = {
  reason: "cancelled" | "denied" | "unavailable";
  next?: Picker;
};

function available(): Picker[] {
  const methods: Picker[] = [];
  // WebView can expose showDirectoryPicker but cancel before showing Android's chooser.
  const webview =
    /Android/i.test(navigator.userAgent) && /\bwv\b|DuckDuckGo|\bDdg\//i.test(navigator.userAgent);
  if (!webview && typeof window.showDirectoryPicker === "function") methods.push("native");
  if ("webkitdirectory" in document.createElement("input")) methods.push("directory");
  methods.push("files");
  return methods;
}

function chooseFiles(kind: "directory" | "files") {
  const input = document.createElement("input");
  return Effect.async<Selection, unknown>((resume) => {
    input.type = "file";
    input.multiple = true;
    input.hidden = true;
    if (kind === "directory") input.webkitdirectory = true;
    else input.accept = imageAccept;
    const cancel = () => {
      resume(Effect.fail(new DOMException("Cancelled", "AbortError")));
    };
    input.oncancel = cancel;
    input.onchange = () => {
      const files = Array.from(input.files ?? []);
      if (!files.length) return cancel();
      // Some mobile hosts return ordinary files even for a directory input.
      const directory =
        kind === "directory" && files.every((file) => file.webkitRelativePath?.includes("/"));
      resume(Effect.succeed({ kind: directory ? "directory" : "files", files }));
    };
    document.body.append(input);
    try {
      if (input.showPicker) input.showPicker();
      else input.click();
    } catch (error) {
      resume(Effect.fail(error));
    }
  }).pipe(Effect.ensuring(Effect.sync(() => input.remove())));
}

export class FolderPicker extends Effect.Service<FolderPicker>()("fotoflex/FolderPicker", {
  sync: () => {
    const key = "fotoflex.folderPicker";
    let preferred: string | null = null;
    try {
      preferred = sessionStorage.getItem(key);
    } catch {
      // Private browsing may only allow an in-memory preference.
    }
    function remember(method: Picker) {
      preferred = method;
      try {
        sessionStorage.setItem(key, method);
      } catch {
        // Keep the runtime preference.
      }
    }
    return {
      pick: (requested?: Picker) =>
        Effect.gen(function* () {
          const methods = available();
          const method = requested ?? methods.find((m) => m === preferred) ?? methods[0];
          const next = methods[methods.indexOf(method) + 1];
          const open =
            method === "native"
              ? Effect.tryPromise({
                  try: async (): Promise<Selection> => ({
                    kind: "native",
                    handle: await window.showDirectoryPicker({ mode: "read" }),
                  }),
                  catch: (error) => error,
                })
              : chooseFiles(method);
          const selection = yield* open.pipe(
            Effect.mapError((error): Failure => {
              const name = error instanceof DOMException ? error.name : "";
              if (name === "AbortError") return { reason: "cancelled", next };
              if (next) remember(next);
              return {
                reason:
                  name === "NotAllowedError" || name === "SecurityError" ? "denied" : "unavailable",
                next,
              };
            }),
          );
          if (requested === "directory" && selection.kind === "directory") remember("directory");
          return selection;
        }),
    };
  },
}) {}
