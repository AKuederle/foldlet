import * as Effect from "effect/Effect";
import type { Unzipped } from "fflate";
import type { ArchiveRequest } from "./archiveFormat";

// Each job owns a worker. Interruption terminates even synchronous ZIP operations.
function processArchive<A>(request: ArchiveRequest) {
  return Effect.acquireUseRelease(
    Effect.try(
      () => new Worker(new URL("./archive.worker.ts", import.meta.url), { type: "module" }),
    ),
    (worker) =>
      Effect.async<A, Error>((resume) => {
        worker.onmessage = ({ data }) =>
          resume(data.error ? Effect.fail(Error(data.error)) : Effect.succeed(data));
        worker.onerror = worker.onmessageerror = () =>
          resume(Effect.fail(Error("Could not process ZIP file.")));
        // Packing consumes the buffers. The caller has already finished hashing them.
        const transfer =
          request.kind === "pack"
            ? [
                ...new Set(
                  Object.values(request.files)
                    .map((part) => part.buffer)
                    .filter((buffer) => buffer instanceof ArrayBuffer),
                ),
              ]
            : [];
        worker.postMessage(request, transfer);
      }),
    (worker) => Effect.sync(() => worker.terminate()),
  );
}

export class ArchiveService extends Effect.Service<ArchiveService>()("fotoflex/ArchiveService", {
  effect: Effect.gen(function* () {
    const slot = yield* Effect.makeSemaphore(1);
    return {
      pack: (files: Record<string, Uint8Array>) =>
        slot.withPermits(1)(processArchive<Blob>({ kind: "pack", files })),
      unpack: (file: Blob) =>
        slot.withPermits(1)(processArchive<Unzipped>({ kind: "unpack", file })),
    };
  }),
}) {}
