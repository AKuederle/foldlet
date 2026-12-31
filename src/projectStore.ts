import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { observable } from "./observable.ts";
import { schemaVersion, storedProject, workspaceSchema, type StoredProject } from "./domain.ts";
import { formats } from "./print.ts";

const DB_NAME = "fotoflex";
const DB_VERSION = 4;
const WORKSPACE_STORE = "workspace";
const WORKSPACE_KEY = "current";
const PHOTOS_STORE = "photos";
const THUMBNAILS_STORE = "thumbnails";
const LEGACY_STORAGE_KEY = "fotoflex.workspace";

export const blockedMessage =
  "Close other fotoflex tabs on this device to finish opening your photos. This tab will continue automatically.";
export const storageBlocked = observable(false);

export type SaveErrorKind = "quota" | "unreadable" | "storage";
export class WorkspaceConflict extends Error {
  constructor() {
    super("Another tab changed this project.");
    this.name = "WorkspaceConflict";
  }
}

export class StorageError extends Error {
  readonly kind: SaveErrorKind;
  constructor(kind: SaveErrorKind, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "StorageError";
    this.kind = kind;
  }
}

export type ProjectRecord = { rev: number; project: StoredProject; modified: number };
export type Change = {
  project: StoredProject;
  expected: number;
  imports: Map<string, Blob>;
  thumbnails: Map<string, Blob>;
  signal?: AbortSignal;
};

let dbPromise: Promise<IDBDatabase> | undefined;
function resetDb(expected?: IDBDatabase) {
  if (!expected) {
    dbPromise = undefined;
    return;
  }
  const current = dbPromise;
  current?.then(
    (conn) => {
      if (conn === expected && dbPromise === current) dbPromise = undefined;
    },
    () => {},
  );
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const pending = new Promise<IDBDatabase>((resolve, reject) => {
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (error) {
      reject(error);
      return;
    }
    req.onblocked = () => storageBlocked.set(true);
    req.onupgradeneeded = () => {
      const result = req.result;
      if (!result.objectStoreNames.contains(PHOTOS_STORE)) result.createObjectStore(PHOTOS_STORE);
      if (!result.objectStoreNames.contains(THUMBNAILS_STORE))
        result.createObjectStore(THUMBNAILS_STORE);
      if (!result.objectStoreNames.contains(WORKSPACE_STORE))
        result.createObjectStore(WORKSPACE_STORE);
    };
    req.onsuccess = () => {
      storageBlocked.set(false);
      const connection = req.result;
      connection.onversionchange = () => {
        connection.close();
        if (dbPromise === pending) dbPromise = undefined;
      };
      connection.onclose = () => {
        if (dbPromise === pending) dbPromise = undefined;
      };
      resolve(connection);
    };
    req.onerror = () => {
      storageBlocked.set(false);
      if (dbPromise === pending) dbPromise = undefined;
      reject(req.error ?? new Error("Could not open browser storage"));
    };
  });
  dbPromise = pending;
  pending.catch(() => {
    if (dbPromise === pending) dbPromise = undefined;
  });
  return pending;
}

function isRetryableDbError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = (error as { name?: unknown }).name;
  return (
    name === "InvalidStateError" || name === "UnknownError" || name === "TransactionInactiveError"
  );
}

export async function withDb<T>(op: (db: IDBDatabase) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const conn = await openDb();
    try {
      return await op(conn);
    } catch (error) {
      if (attempt === 0 && isRetryableDbError(error)) {
        try {
          conn.close();
        } catch {
          // Connection may already be closed.
        }
        resetDb(conn);
        continue;
      }
      throw error;
    }
  }
  throw new Error("Unreachable");
}

function requestValue<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

export function classifyStorageError(error: unknown): StorageError {
  if (error instanceof StorageError) return error;
  const name = error && typeof error === "object" ? (error as { name?: unknown }).name : undefined;
  if (name === "QuotaExceededError") {
    return new StorageError(
      "quota",
      "Browser storage is full. Remove unused photos or free up space, then retry.",
      { cause: error },
    );
  }
  if (name === "NotReadableError") {
    return new StorageError(
      "unreadable",
      "Could not read a photo from browser storage. Re-add the photo or retry.",
      { cause: error },
    );
  }
  return new StorageError("storage", "Could not save this project. Check browser storage.", {
    cause: error,
  });
}

function parseWorkspaceRaw(raw: unknown): StoredProject[] {
  if (Array.isArray(raw) && raw.some((p) => p?.schemaVersion > schemaVersion)) {
    throw Error(
      "This workspace needs a newer version of fotoflex. Your projects have not been changed.",
    );
  }
  const projects = Schema.decodeUnknownSync(workspaceSchema)(raw);
  if (projects.some((p) => p.format >= formats.length)) throw Error("Invalid print format");
  return raw as StoredProject[];
}

function readLegacyWorkspace(): string | null {
  if (typeof localStorage === "undefined") return null;
  try {
    return localStorage.getItem(LEGACY_STORAGE_KEY);
  } catch {
    return null;
  }
}

function clearLegacyWorkspace() {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Best-effort cleanup after IndexedDB migration succeeds.
  }
}

export async function readPhoto(id: string): Promise<Blob | undefined> {
  return withDb(async (db) => {
    const tx = db.transaction(PHOTOS_STORE, "readonly");
    const result = await requestValue(tx.objectStore(PHOTOS_STORE).get(id));
    return result instanceof Blob ? result : undefined;
  });
}

export async function readThumbnail(id: string): Promise<Blob | undefined> {
  return withDb(async (db) => {
    const tx = db.transaction(THUMBNAILS_STORE, "readonly");
    const result = await requestValue(tx.objectStore(THUMBNAILS_STORE).get(id));
    return result instanceof Blob ? result : undefined;
  });
}

export async function readPhotosBatch(ids: string[]): Promise<Map<string, Blob>> {
  const result = new Map<string, Blob>();
  if (!ids.length) return result;
  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(PHOTOS_STORE, "readonly");
        const store = tx.objectStore(PHOTOS_STORE);
        for (const id of ids) {
          const req = store.get(id);
          // One unreadable photo should not abort the other reads in this batch.
          req.onerror = (event) => event.preventDefault();
          req.onsuccess = () => {
            if (req.result instanceof Blob) result.set(id, req.result);
          };
        }
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error ?? new Error("Could not read photos"));
      }),
  );
  return result;
}

const keyOf = (id: string) => "project:" + id;

function corrupt(): never {
  throw Error("Stored workspace data is corrupted. Your projects have not been changed.");
}

function revision(raw: unknown) {
  if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < 0) corrupt();
  return raw;
}

// All requests depending on a read are issued inside its success callback.
// A transaction can become inactive across an arbitrary asynchronous boundary.
function transact<A>(
  stores: string[],
  read: (store: IDBObjectStore) => IDBRequest,
  apply: (raw: unknown, tx: IDBTransaction) => A,
) {
  return withDb(
    (db) =>
      new Promise<A>((resolve, reject) => {
        const tx = db.transaction(stores, "readwrite");
        let result: A;
        let failure: unknown;
        tx.onerror = (event) => {
          failure ??= (event.target as IDBRequest).error;
        };
        tx.onabort = () => reject(failure ?? tx.error ?? new DOMException("Aborted", "AbortError"));
        tx.oncomplete = () => resolve(result);
        const request = read(tx.objectStore(WORKSPACE_STORE));
        request.onsuccess = () => {
          try {
            result = apply(request.result, tx);
          } catch (error) {
            failure = error;
            tx.abort();
          }
        };
      }),
  );
}

async function list() {
  const { records, migrated } = await transact(
    [WORKSPACE_STORE],
    (store) => store.getAll(),
    (raw, tx) => {
      const rows = raw as ProjectRecord[];
      const first = rows[0];
      const legacy = rows.length === 0 ? readLegacyWorkspace() : null;
      const previous = first && typeof first === "object" && "projects" in first ? first : null;
      if (previous || legacy !== null) {
        if (rows.length > 1) corrupt();
        const rev = previous ? revision(previous.rev) : 1;
        const projects = parseWorkspaceRaw(previous ? previous.projects : JSON.parse(legacy!));
        const store = tx.objectStore(WORKSPACE_STORE);
        const now = Date.now();
        if (new Set(projects.map((p) => p.id)).size !== projects.length) corrupt();
        const records = projects.map((project, i) => {
          const row = { project, rev, modified: now - i };
          store.put(row, keyOf(project.id));
          return row;
        });
        if (previous) store.delete(WORKSPACE_KEY);
        return { records, migrated: legacy !== null };
      }
      for (const row of rows) {
        if (!row || !Number.isFinite(row.modified)) corrupt();
        revision(row.rev);
      }
      parseWorkspaceRaw(rows.map((row) => row.project));
      return { records: rows.sort((a, b) => b.modified - a.modified), migrated: false };
    },
  );
  if (migrated) clearLegacyWorkspace();
  return records;
}

export function assetIds(project: StoredProject) {
  const ids = new Set<string>();
  for (const item of project.library) if (item.id) ids.add(item.id);
  for (const face of project.faces) {
    if ("placements" in face) {
      for (const { photo } of face.placements) if (photo.id) ids.add(photo.id);
    } else {
      for (const tile of face.tiles) if ("id" in tile && tile.id) ids.add(tile.id);
    }
  }
  return ids;
}

async function commit({ project, expected, imports, signal, thumbnails }: Change) {
  signal?.throwIfAborted();
  Schema.decodeUnknownSync(storedProject)(project);
  const key = keyOf(project.id);
  const keep = assetIds(project);
  return transact(
    [WORKSPACE_STORE, PHOTOS_STORE, THUMBNAILS_STORE],
    (store) => store.get(key),
    (raw, tx) => {
      signal?.throwIfAborted();
      const previous = raw as ProjectRecord | undefined;
      if (previous && previous.project?.id !== project.id) corrupt();
      const rev = previous ? revision(previous.rev) : 0;
      if (previous && !imports.size && JSON.stringify(previous.project) === JSON.stringify(project))
        return { rev, removed: [] as string[] };
      if (rev !== expected) throw new WorkspaceConflict();

      const originals = tx.objectStore(PHOTOS_STORE);
      const previews = tx.objectStore(THUMBNAILS_STORE);
      for (const [id, blob] of imports) {
        originals.put(blob, id);
        const thumb = thumbnails.get(id);
        if (thumb) previews.put(thumb, id);
        else previews.delete(id);
      }
      // UUIDs are project-local. Delete only references dropped by this exact change.
      const removed = previous ? [...assetIds(previous.project)].filter((id) => !keep.has(id)) : [];
      for (const id of removed) {
        originals.delete(id);
        previews.delete(id);
      }
      const record = { rev: rev + 1, project, modified: Date.now() };
      tx.objectStore(WORKSPACE_STORE).put(record, key);
      return { rev: record.rev, removed };
    },
  );
}

export class ProjectStore extends Context.Tag("fotoflex/ProjectStore")<
  ProjectStore,
  {
    list: Effect.Effect<ProjectRecord[], Error>;
    read: (id: string) => Effect.Effect<ProjectRecord, Error>;
    commit: (
      change: Change,
    ) => Effect.Effect<
      { rev: number; removed: string[] },
      StorageError | WorkspaceConflict | DOMException
    >;
  }
>() {}

export function closeDatabase() {
  const pending = dbPromise;
  resetDb();
  pending?.then(
    (db) => db.close(),
    () => {},
  );
}

export const StorageLive = Layer.scoped(
  ProjectStore,
  Effect.acquireRelease(
    Effect.succeed({
      read: (id: string) =>
        Effect.tryPromise({
          try: () =>
            withDb(async (db) => {
              const store = db
                .transaction(WORKSPACE_STORE, "readonly")
                .objectStore(WORKSPACE_STORE);
              const record: ProjectRecord | undefined = await requestValue(store.get(keyOf(id)));
              if (!record) throw Error("Project not found on this device.");
              revision(record.rev);
              const [project] = parseWorkspaceRaw([record.project]);
              if (project.id !== id) corrupt();
              return record;
            }),
          catch: (error) => (error instanceof Error ? error : classifyStorageError(error)),
        }),
      list: Effect.tryPromise({
        try: list,
        catch: (error) => (error instanceof Error ? error : classifyStorageError(error)),
      }),
      commit: (change: Change) =>
        Effect.tryPromise({
          try: () => commit(change),
          catch: (error) =>
            error instanceof WorkspaceConflict ||
            (change.signal?.aborted && error instanceof DOMException && error.name === "AbortError")
              ? error
              : classifyStorageError(error),
        }),
    }),
    () => Effect.sync(closeDatabase),
  ),
);
