import * as Effect from "effect/Effect";
import type { Project } from "./domain.ts";
import type { Model } from "./model.ts";
import { finishedSize, formats, sheet } from "./print.ts";
import { ArchiveService } from "./archiveService.ts";

function jpeg(project: Project, model: Model, page: number) {
  return Effect.tryPromise(
    () =>
      new Promise<Blob>((resolve, reject) => {
        const canvas = sheet(project, model, 300, false, page);
        canvas.toBlob(
          (blob) => {
            canvas.width = 0;
            if (blob) resolve(blob);
            else reject(Error("JPEG export failed"));
          },
          "image/jpeg",
          0.98,
        );
      }),
  );
}

// Render one full-resolution page at a time across all output jobs.
export class OutputService extends Effect.Service<OutputService>()("fotoflex/Output", {
  effect: Effect.gen(function* () {
    const slot = yield* Effect.makeSemaphore(1);
    return {
      guide: (project: Project, model: Model) =>
        slot.withPermits(1)(
          Effect.tryPromise(async () => {
            const { assemblyPdf } = await import("./assembly.ts");
            return assemblyPdf(project, model);
          }),
        ),
      prints: (project: Project, model: Model) =>
        slot.withPermits(1)(
          Effect.gen(function* () {
            const size = finishedSize(project);
            const name =
              project.name +
              "-" +
              project.printStyle +
              "-" +
              formats[project.format][0] +
              "-" +
              size.value +
              "mm";
            if (size.pages.length === 1)
              return { file: yield* jpeg(project, model, 0), name: name + ".jpg" };
            const files: Record<string, Uint8Array> = {};
            for (const page of size.pages.keys()) {
              const image = yield* jpeg(project, model, page);
              const bytes = yield* Effect.tryPromise(() => image.arrayBuffer());
              files[`Print ${page + 1} of ${size.pages.length}.jpg`] = new Uint8Array(bytes);
            }
            const archive = yield* ArchiveService;
            return { file: yield* archive.pack(files), name: name + ".zip" };
          }),
        ),
    };
  }),
}) {}
