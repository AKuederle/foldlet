import libheifFactory from "libheif-js/libheif-wasm/libheif-bundle.mjs";

type DecodeRequest = {
  id: number;
  bytes: Uint8Array;
};

type DecodeResponse =
  | { id: number; blob: Blob }
  | { id: number; width: number; height: number; data: ArrayBuffer; hasAlpha: boolean }
  | { id: number; error: string };

let decoder: InstanceType<ReturnType<typeof libheifFactory>["HeifDecoder"]> | undefined;

function getDecoder() {
  if (!decoder) {
    const libheif = libheifFactory();
    decoder = new libheif.HeifDecoder();
  }
  return decoder;
}

function hasTransparency(rgba: Uint8ClampedArray) {
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < 255) return true;
  }
  return false;
}

self.onmessage = async (event: MessageEvent<DecodeRequest>) => {
  const { id, bytes } = event.data;
  try {
    const images = getDecoder().decode(bytes);
    if (!images.length) throw Error("Could not decode HEIC image.");
    const primary = images.find((img) => img.is_primary()) ?? images[0];
    let width = 0;
    let height = 0;
    let rgba: Uint8ClampedArray<ArrayBuffer>;
    let declaredAlpha = false;
    try {
      width = primary.get_width();
      height = primary.get_height();
      if (!(width > 0 && height > 0)) throw Error("Invalid HEIC dimensions.");
      declaredAlpha = primary.has_alpha_channel();
      rgba = new Uint8ClampedArray(width * height * 4);
      await new Promise<void>((resolve, reject) => {
        primary.display({ data: rgba, width, height }, (result) => {
          if (result) resolve();
          else reject(Error("Could not render HEIC image."));
        });
      });
    } finally {
      for (const img of images) img.free();
    }
    const hasAlpha = declaredAlpha && hasTransparency(rgba);
    if (typeof OffscreenCanvas !== "undefined") {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.putImageData(new ImageData(rgba, width, height), 0, 0);
        const type = hasAlpha ? "image/png" : "image/jpeg";
        const blob = await canvas.convertToBlob({ type, quality: 0.92 });
        const response: DecodeResponse = { id, blob };
        self.postMessage(response);
        return;
      }
    }
    const buffer = rgba.buffer;
    const response: DecodeResponse = { id, width, height, data: buffer, hasAlpha };
    self.postMessage(response, [buffer]);
  } catch (error) {
    const response: DecodeResponse = {
      id,
      error: error instanceof Error ? error.message : String(error),
    };
    self.postMessage(response);
  }
};
