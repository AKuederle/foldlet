export const maxPhotos = 1000;
export const maxManifest = 2 * 1024 * 1024;
export const invalid = "Invalid or incomplete .fotoflex project.";
export function check(condition: unknown): asserts condition {
  if (!condition) throw Error(invalid);
}

export type ArchiveRequest =
  | { kind: "pack"; files: Record<string, Uint8Array> }
  | { kind: "unpack"; file: Blob };
