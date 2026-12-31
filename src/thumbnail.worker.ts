// One in-flight request per worker. The caller owns fallback for unsupported formats.
self.onmessage = async ({ data }: MessageEvent<{ file: Blob; maxSide: number }>) => {
  const { file, maxSide } = data;
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(file);
    const scale = maxSide / Math.max(bitmap.width, bitmap.height);
    if (scale >= 1) return self.postMessage(file);
    const canvas = new OffscreenCanvas(
      Math.max(1, Math.round(bitmap.width * scale)),
      Math.max(1, Math.round(bitmap.height * scale)),
    );
    const context = canvas.getContext("2d");
    if (!context) return self.postMessage(null);
    context.imageSmoothingQuality = "medium";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const type = file.type === "image/jpeg" ? "image/jpeg" : "image/webp";
    self.postMessage(await canvas.convertToBlob({ type, quality: 0.82 }));
  } catch {
    self.postMessage(null);
  } finally {
    bitmap?.close();
  }
};
export {};
