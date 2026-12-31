export const imageAccept = "image/*,.heic,.heif";
const HEIC_QUALITY = 0.92;
const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs"]);
const HEIF_GENERIC_BRANDS = new Set(["mif1", "msf1"]);
const AVIF_BRANDS = new Set(["avif", "avis"]);

export function isHeicName(name: string) {
  return /\.hei[cf]$/i.test(name);
}

export function isHeicMime(type: string) {
  return /^image\/hei[cf](-sequence)?$/i.test(type.split(";")[0].trim());
}

export function isSupportedImage(file: { name: string; type: string }) {
  return file.type.startsWith("image/") || isHeicName(file.name);
}

function fourcc(bytes: Uint8Array, offset: number) {
  return String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3],
  );
}

export function isHeicBytes(bytes: Uint8Array) {
  if (bytes.length < 12) return false;
  if (fourcc(bytes, 4) !== "ftyp") return false;
  const declaredSize =
    ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
  const end = declaredSize === 0 ? bytes.length : Math.min(declaredSize, bytes.length);
  if (end < 12) return false;
  const major = fourcc(bytes, 8);
  const brands = [major];
  for (let offset = 16; offset + 4 <= end; offset += 4) {
    brands.push(fourcc(bytes, offset));
  }
  if (brands.some((brand) => HEIC_BRANDS.has(brand))) return true;
  if (HEIF_GENERIC_BRANDS.has(major) && !brands.some((brand) => AVIF_BRANDS.has(brand))) {
    return true;
  }
  return false;
}

export async function isHeicBlob(blob: Blob) {
  const header = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
  return isHeicBytes(header);
}

function hasTransparency(rgba: Uint8ClampedArray) {
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < 255) return true;
  }
  return false;
}

async function encodeCanvas(canvas: HTMLCanvasElement, hasAlpha: boolean): Promise<Blob> {
  const type = hasAlpha ? "image/png" : "image/jpeg";
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, type, HEIC_QUALITY),
  );
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw Error("Could not encode converted HEIC image.");
  return blob;
}

async function tryNativeConvert(blob: Blob): Promise<Blob | null> {
  if (typeof document === "undefined" || typeof createImageBitmap !== "function") return null;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return null;
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return await encodeCanvas(canvas, hasTransparency(data));
  } finally {
    bitmap.close();
  }
}

type WorkerResponse =
  | { id: number; blob: Blob }
  | { id: number; width: number; height: number; data: ArrayBuffer; hasAlpha: boolean }
  | { id: number; error: string };

let worker: Worker | null = null;
let nextId = 1;
let queue: Promise<unknown> = Promise.resolve();

function decodeInWorker(bytes: Uint8Array): Promise<Blob> {
  const run = async (): Promise<Blob> => {
    if (!worker) {
      worker = new Worker(new URL("./heic.worker.ts", import.meta.url), { type: "module" });
    }
    const active = worker;
    const id = nextId++;
    const response = await new Promise<WorkerResponse>((resolve, reject) => {
      const cleanup = () => {
        active.removeEventListener("message", onMessage);
        active.removeEventListener("error", onError);
      };
      const onMessage = (event: MessageEvent<WorkerResponse>) => {
        if (event.data.id !== id) return;
        cleanup();
        resolve(event.data);
      };
      const onError = (event: ErrorEvent) => {
        cleanup();
        if (worker === active) {
          worker.terminate();
          worker = null;
        }
        reject(Error(event.message || "HEIC decoder worker failed."));
      };
      active.addEventListener("message", onMessage);
      active.addEventListener("error", onError);
      const copy = bytes.slice();
      active.postMessage({ id, bytes: copy }, [copy.buffer]);
    });
    if ("error" in response) throw Error(response.error);
    if ("blob" in response) return response.blob;
    const canvas = document.createElement("canvas");
    canvas.width = response.width;
    canvas.height = response.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Could not create canvas for HEIC conversion.");
    ctx.putImageData(
      new ImageData(new Uint8ClampedArray(response.data), response.width, response.height),
      0,
      0,
    );
    return encodeCanvas(canvas, response.hasAlpha);
  };
  const task = queue.then(run, run);
  queue = task.catch(() => {});
  return task;
}

export async function convertIfHeic(blob: Blob): Promise<Blob> {
  if (!(await isHeicBlob(blob))) return blob;
  const native = await tryNativeConvert(blob);
  if (native) return native;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return decodeInWorker(bytes);
}
