import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { isHeicBlob, isHeicBytes, makeHeicDecoder, tryNativeConvert } from "./heic.ts";

export const THUMB_MAX_SIDE = 320;

function makeThumbnailWorker() {
  let worker: Worker | undefined;
  function close() {
    worker?.terminate();
    worker = undefined;
  }
  async function resize(file: Blob) {
    if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") return null;
    const active = (worker ??= new Worker(new URL("./thumbnail.worker.ts", import.meta.url), {
      type: "module",
    }));
    try {
      return await new Promise<Blob | null>((resolve) => {
        active.onmessage = ({ data }) => resolve(data);
        active.onerror = () => {
          close();
          resolve(null);
        };
        active.postMessage({ file, maxSide: THUMB_MAX_SIDE });
      });
    } finally {
      active.onmessage = active.onerror = null;
    }
  }
  return { close, resize };
}

const makeMedia = Effect.gen(function* () {
  const thumbnails = yield* Effect.acquireRelease(Effect.sync(makeThumbnailWorker), (worker) =>
    Effect.sync(worker.close),
  );
  const thumbnailSlot = yield* Effect.makeSemaphore(1);
  const decodes = yield* Effect.makeSemaphore(4);
  const background = yield* Effect.makeSemaphore(2);

  const resize = (file: Blob) =>
    thumbnailSlot
      .withPermits(1)(Effect.uninterruptible(Effect.tryPromise(() => thumbnails.resize(file))))
      .pipe(Effect.orElseSucceed(() => null));
  return {
    resize,
    foreground: decodes.withPermits(1),
    prefetch: <A, E, R>(task: Effect.Effect<A, E, R>) =>
      background.withPermits(1)(decodes.withPermits(1)(task)),
  };
});

export class MediaService extends Context.Tag("fotoflex/MediaService")<
  MediaService,
  Effect.Effect.Success<typeof makeMedia>
>() {}

export async function checksum(bytes: Uint8Array<ArrayBuffer>) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function imageHash(blob: Blob) {
  return checksum(new Uint8Array(await blob.arrayBuffer()));
}

// This service is the single format boundary for device files, linked folders,
// archive entries and previews. Hash the captured source before normalization
// so a known HEIC original can be reused without allocating another bitmap.
const makeImporter = Effect.gen(function* () {
  const heic = yield* Effect.acquireRelease(Effect.sync(makeHeicDecoder), (decoder) =>
    Effect.sync(decoder.close),
  );
  const heicSlot = yield* Effect.makeSemaphore(1);
  // libheif reuses a single decoder. Keep its permit until the active request
  // actually settles, even if its owner has already lost interest in the result.
  const convert = (blob: Blob, maxSide?: number) =>
    heicSlot.withPermits(1)(
      Effect.uninterruptible(
        Effect.tryPromise(async () => {
          const native = await tryNativeConvert(blob, maxSide);
          if (native) return native;
          return heic.decode(new Uint8Array(await blob.arrayBuffer()), maxSide);
        }),
      ),
    );
  const normalize = (blob: Blob, maxSide?: number) =>
    Effect.flatMap(
      Effect.tryPromise(() => isHeicBlob(blob)),
      (heic) => (heic ? convert(blob, maxSide) : Effect.succeed(blob)),
    );
  const capture = (file: Blob) =>
    Effect.gen(function* () {
      const bytes = new Uint8Array(yield* Effect.tryPromise(() => file.arrayBuffer()));
      const digest = yield* Effect.tryPromise(() => checksum(bytes));
      const blob = new Blob([bytes], { type: file.type });
      const sourceHash = isHeicBytes(bytes) ? digest : undefined;
      const prepare = sourceHash
        ? Effect.flatMap(convert(blob), (normalized) =>
            Effect.map(
              Effect.tryPromise(() => imageHash(normalized)),
              (hash) => ({ blob: normalized, hash }),
            ),
          )
        : Effect.succeed({ blob, hash: digest });
      return { sourceHash, prepare };
    });
  return { capture, normalize };
});

export class ImageImporter extends Context.Tag("fotoflex/ImageImporter")<
  ImageImporter,
  Effect.Effect.Success<typeof makeImporter>
>() {}

export const MediaLive = Layer.merge(
  Layer.scoped(MediaService, makeMedia),
  Layer.scoped(ImageImporter, makeImporter),
);
