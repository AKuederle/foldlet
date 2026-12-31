import { createAtom } from "@tanstack/react-store";
import { schemaVersion, storedProject, workspaceSchema, type StoredProject } from "./domain.ts";
import { formats } from "./print.ts";

const DB_NAME = "fotoflex";
const DB_VERSION = 3;
const WORKSPACE_STORE = "workspace";
const WORKSPACE_KEY = "current";
const PHOTOS_STORE = "photos";
const THUMBNAILS_STORE = "thumbnails";
const LEGACY_STORAGE_KEY = "fotoflex.workspace";
const CHANNEL_NAME = "fotoflex.workspace";

export const blockedMessage =
  "Close other fotoflex tabs on this device to finish opening your photos. This tab will continue automatically.";
export const storageBlocked = createAtom(false);

export type SaveErrorKind = "quota" | "unreadable" | "storage";
export type SaveState =
  | { status: "saved" }
  | { status: "saving" }
  | { status: "conflict" }
  | { status: "error"; kind: SaveErrorKind; message: string };

export const saveState = createAtom<SaveState>({ status: "saved" });

export class WorkspaceConflict extends Error {
  constructor() {
    super("Another tab changed this workspace.");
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

type WorkspaceRecord = {
  rev: number;
  projects: StoredProject[];
};

const tabId =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);

let dbPromise: Promise<IDBDatabase> | undefined;
let expectedRev = 0;
let persistRequested = false;

const stagedPhotos = new Map<string, Blob>();
const stagedThumbnails = new Map<string, Blob>();
const stagedOnlyIds = new Set<string>();
const redundantIds = new Set<string>();
const discardListeners = new Set<(id: string) => void>();
const commitListeners = new Set<(ids: string[]) => void>();

let writerQueue: Promise<void> = Promise.resolve();
let latestScheduled: StoredProject[] | null = null;
let scheduleSeq = 0;
let lastCommittedSeq = 0;
let autosavePending = false;
let autosaveQueued = false;
let autosaveRunning = false;

let channel: BroadcastChannel | undefined;
if (typeof window !== "undefined" && typeof BroadcastChannel !== "undefined") {
  channel = new BroadcastChannel(CHANNEL_NAME);
  channel.addEventListener("message", (event) => {
    const data = event.data as { type?: string; rev?: number; tabId?: string } | null;
    if (!data || data.type !== "saved" || data.tabId === tabId) return;
    if (typeof data.rev === "number" && data.rev > expectedRev) {
      saveState.set({ status: "conflict" });
    }
  });
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
  const flushOnHide = () => {
    if (autosavePending && latestScheduled) {
      autosaveQueued = false;
      void drainAutosave();
    }
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushOnHide();
  });
  window.addEventListener("pagehide", flushOnHide);
}

export function onDiscard(listener: (id: string) => void) {
  discardListeners.add(listener);
  return () => discardListeners.delete(listener);
}

export function onCommit(listener: (ids: string[]) => void) {
  commitListeners.add(listener);
  return () => commitListeners.delete(listener);
}

export function stagePhoto(id: string, blob: Blob, thumb: Blob, isNew = true) {
  stagedPhotos.set(id, blob);
  stagedThumbnails.set(id, thumb);
  if (isNew) stagedOnlyIds.add(id);
  else stagedOnlyIds.delete(id);
}

export function isStaged(id: string): boolean {
  return stagedPhotos.has(id);
}

export function markRedundant(id: string) {
  redundantIds.add(id);
}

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
      if (dbPromise === pending) dbPromise = undefined;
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

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    let requestError: unknown;
    tx.onerror = (event) => {
      requestError ??= (event.target as IDBRequest | null)?.error ?? tx.error;
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(tx.error ?? requestError ?? new DOMException("Aborted", "AbortError"));
  });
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
  const projects = workspaceSchema.parse(raw);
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

function normalizeRecord(value: unknown): WorkspaceRecord | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object") {
    throw Error("Stored workspace data is corrupted. Your projects have not been changed.");
  }
  const candidate = value as { rev?: unknown; projects?: unknown };
  if (
    typeof candidate.rev !== "number" ||
    !Number.isInteger(candidate.rev) ||
    candidate.rev < 0 ||
    !Array.isArray(candidate.projects)
  ) {
    throw Error("Stored workspace data is corrupted. Your projects have not been changed.");
  }
  return { rev: candidate.rev, projects: candidate.projects as StoredProject[] };
}

export async function loadWorkspace(): Promise<StoredProject[]> {
  autosavePending = false;
  autosaveQueued = false;
  latestScheduled = null;
  stagedPhotos.clear();
  stagedThumbnails.clear();
  stagedOnlyIds.clear();
  redundantIds.clear();
  saveState.set({ status: "saved" });

  let record = await withDb(async (db) => {
    const tx = db.transaction(WORKSPACE_STORE, "readonly");
    const raw = await requestValue(tx.objectStore(WORKSPACE_STORE).get(WORKSPACE_KEY));
    return normalizeRecord(raw);
  });

  if (!record) {
    const legacy = readLegacyWorkspace();
    if (legacy !== null) {
      const parsed = parseWorkspaceRaw(JSON.parse(legacy));
      record = await withDb(
        (db) =>
          new Promise<WorkspaceRecord>((resolve, reject) => {
            const tx = db.transaction(WORKSPACE_STORE, "readwrite");
            const store = tx.objectStore(WORKSPACE_STORE);
            let result: WorkspaceRecord = { rev: 1, projects: parsed };
            let requestError: unknown;
            tx.onerror = (event) => {
              requestError ??= (event.target as IDBRequest | null)?.error ?? tx.error;
            };
            tx.oncomplete = () => resolve(result);
            tx.onabort = () =>
              reject(tx.error ?? requestError ?? new DOMException("Aborted", "AbortError"));
            const getReq = store.get(WORKSPACE_KEY);
            getReq.onsuccess = () => {
              try {
                const existing = normalizeRecord(getReq.result);
                if (existing) {
                  result = existing;
                } else {
                  store.put(result, WORKSPACE_KEY);
                }
              } catch (err) {
                requestError = err;
                try {
                  tx.abort();
                } catch {
                  // Transaction may already be aborting.
                }
              }
            };
          }),
      );
      clearLegacyWorkspace();
    }
  }

  if (!record) {
    expectedRev = 0;
    return [];
  }

  const projects = parseWorkspaceRaw(record.projects);
  expectedRev = record.rev;
  return projects;
}

export async function readPhoto(id: string): Promise<Blob | undefined> {
  const staged = stagedPhotos.get(id);
  if (staged) return staged;
  return withDb(async (db) => {
    const tx = db.transaction(PHOTOS_STORE, "readonly");
    const result = await requestValue(tx.objectStore(PHOTOS_STORE).get(id));
    return result instanceof Blob ? result : undefined;
  });
}

export async function readThumbnail(id: string): Promise<Blob | undefined> {
  const staged = stagedThumbnails.get(id);
  if (staged) return staged;
  return withDb(async (db) => {
    const tx = db.transaction(THUMBNAILS_STORE, "readonly");
    const result = await requestValue(tx.objectStore(THUMBNAILS_STORE).get(id));
    return result instanceof Blob ? result : undefined;
  });
}

export async function readPhotosBatch(ids: string[]): Promise<Map<string, Blob>> {
  const result = new Map<string, Blob>();
  const missing: string[] = [];
  for (const id of ids) {
    const blob = stagedPhotos.get(id);
    if (blob) result.set(id, blob);
    else missing.push(id);
  }
  if (!missing.length) return result;
  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(PHOTOS_STORE, "readonly");
        const store = tx.objectStore(PHOTOS_STORE);
        for (const id of missing) {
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

export async function discardBlobs(ids: string[]): Promise<void> {
  const persistedIds: string[] = [];
  for (const id of ids) {
    stagedPhotos.delete(id);
    stagedThumbnails.delete(id);
    redundantIds.delete(id);
    if (!stagedOnlyIds.delete(id)) persistedIds.push(id);
    for (const listener of discardListeners) listener(id);
  }
  if (!persistedIds.length) return;
  await withDb(async (db) => {
    const tx = db.transaction([PHOTOS_STORE, THUMBNAILS_STORE], "readwrite");
    const photos = tx.objectStore(PHOTOS_STORE);
    const thumbnails = tx.objectStore(THUMBNAILS_STORE);
    for (const id of persistedIds) {
      photos.delete(id);
      thumbnails.delete(id);
    }
    await txDone(tx);
  });
}

function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const run = writerQueue.then(task, task);
  writerQueue = run.then(
    () => {},
    () => {},
  );
  return run;
}

function requestPersistentStorage() {
  if (persistRequested) return;
  persistRequested = true;
  if (typeof navigator !== "undefined" && typeof navigator.storage?.persist === "function") {
    navigator.storage.persist().catch(() => {});
  }
}

async function commitWorkspace(
  projects: StoredProject[],
  options: { signal?: AbortSignal; trackState: boolean },
): Promise<void> {
  const { signal, trackState } = options;
  signal?.throwIfAborted();
  // Validate the active snapshot before replacing any persisted data.
  if (projects[0]) storedProject.parse(projects[0]);
  const nextJson = JSON.stringify(projects);
  if (trackState && saveState.get().status === "saved") {
    saveState.set({ status: "saving" });
  }

  let committedRev = expectedRev;
  let wrote = false;
  let committedImports: string[] = [];
  let deletedRedundant: string[] = [];

  try {
    await withDb(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction([WORKSPACE_STORE, PHOTOS_STORE, THUMBNAILS_STORE], "readwrite");
          const workspaceStore = tx.objectStore(WORKSPACE_STORE);
          const photoStore = tx.objectStore(PHOTOS_STORE);
          const thumbStore = tx.objectStore(THUMBNAILS_STORE);

          let settled = false;
          let requestError: unknown;
          let txCommittedRev = expectedRev;
          let txWrote = false;
          let txImports: string[] = [];
          let txDeleted: string[] = [];

          const fail = (err: unknown) => {
            if (settled) return;
            settled = true;
            reject(err);
          };

          tx.onerror = (event) => {
            requestError ??= (event.target as IDBRequest | null)?.error ?? tx.error;
          };
          tx.onabort = () =>
            fail(tx.error ?? requestError ?? new DOMException("Aborted", "AbortError"));
          tx.oncomplete = () => {
            if (settled) return;
            settled = true;
            committedRev = txCommittedRev;
            wrote = txWrote;
            committedImports = txImports;
            deletedRedundant = txDeleted;
            resolve();
          };

          const getReq = workspaceStore.get(WORKSPACE_KEY);
          getReq.onsuccess = () => {
            if (settled) return;
            try {
              if (signal?.aborted) {
                fail(signal.reason ?? new DOMException("Aborted", "AbortError"));
                try {
                  tx.abort();
                } catch {
                  // Transaction may already be aborting.
                }
                return;
              }

              const stored = normalizeRecord(getReq.result);
              const storedRev = stored?.rev ?? 0;
              const storedJson = stored ? JSON.stringify(stored.projects) : null;

              if (storedRev !== expectedRev && storedJson !== nextJson) {
                fail(new WorkspaceConflict());
                try {
                  tx.abort();
                } catch {
                  // Transaction may already be aborting.
                }
                return;
              }

              const imports = [...stagedPhotos].filter(([id]) => nextJson.includes(id));
              const unused = [...redundantIds].filter((id) => !nextJson.includes(id));

              if (storedJson === nextJson && imports.length === 0 && unused.length === 0) {
                txCommittedRev = storedRev;
                txWrote = false;
                return;
              }

              for (const [id, blob] of imports) {
                photoStore.put(blob, id);
                const thumb = stagedThumbnails.get(id);
                if (thumb) thumbStore.put(thumb, id);
              }
              for (const id of unused) {
                photoStore.delete(id);
                thumbStore.delete(id);
              }

              const nextRev = storedRev + 1;
              workspaceStore.put(
                { rev: nextRev, projects } satisfies WorkspaceRecord,
                WORKSPACE_KEY,
              );
              txCommittedRev = nextRev;
              txWrote = true;
              txImports = imports.map(([id]) => id);
              txDeleted = unused;
            } catch (err) {
              fail(err);
              try {
                tx.abort();
              } catch {
                // Transaction may already be aborting.
              }
            }
          };
        }),
    );
  } catch (error) {
    if (error instanceof WorkspaceConflict) {
      saveState.set({ status: "conflict" });
      throw error;
    }
    if (signal?.aborted) throw error;
    console.error("fotoflex save failed:", error);
    const classified = classifyStorageError(error);
    if (trackState) {
      const prev = saveState.get();
      if (
        prev.status !== "error" ||
        prev.kind !== classified.kind ||
        prev.message !== classified.message
      ) {
        saveState.set({ status: "error", kind: classified.kind, message: classified.message });
      }
    }
    throw classified;
  }

  expectedRev = committedRev;
  for (const id of committedImports) {
    stagedPhotos.delete(id);
    stagedThumbnails.delete(id);
    stagedOnlyIds.delete(id);
  }
  if (committedImports.length) {
    for (const listener of commitListeners) listener(committedImports);
  }
  for (const id of deletedRedundant) {
    redundantIds.delete(id);
    for (const listener of discardListeners) listener(id);
  }
  if (wrote) {
    requestPersistentStorage();
    channel?.postMessage({ type: "saved", rev: committedRev, tabId });
  }
  if (trackState || saveState.get().status === "conflict") {
    saveState.set({ status: "saved" });
  }
}

async function drainAutosave() {
  if (autosaveRunning) return;
  autosaveRunning = true;
  try {
    while (autosavePending && latestScheduled) {
      const target = latestScheduled;
      const targetSeq = scheduleSeq;
      autosavePending = false;
      try {
        await enqueueWrite(async () => {
          if (targetSeq <= lastCommittedSeq) return;
          await commitWorkspace(target, { trackState: true });
          if (targetSeq > lastCommittedSeq) lastCommittedSeq = targetSeq;
        });
      } catch {
        // Error and conflict states are published to saveState; stop retrying until
        // the next user edit or explicit retrySave().
        break;
      }
    }
  } finally {
    autosaveRunning = false;
  }
}

export function scheduleSave(projects: StoredProject[]) {
  scheduleSeq++;
  latestScheduled = projects;
  autosavePending = true;
  if (autosaveQueued || autosaveRunning) return;
  autosaveQueued = true;
  queueMicrotask(() => {
    autosaveQueued = false;
    void drainAutosave();
  });
}

export function saveNow(projects: StoredProject[], signal?: AbortSignal): Promise<void> {
  const seqAtCall = scheduleSeq;
  return enqueueWrite(async () => {
    await commitWorkspace(projects, { signal, trackState: false });
    if (seqAtCall > lastCommittedSeq) lastCommittedSeq = seqAtCall;
    if (scheduleSeq === seqAtCall) {
      latestScheduled = projects;
      autosavePending = false;
    }
  });
}

export function retrySave(): Promise<void> {
  if (!latestScheduled) return Promise.resolve();
  const target = latestScheduled;
  const targetSeq = scheduleSeq;
  return enqueueWrite(async () => {
    if (targetSeq <= lastCommittedSeq) return;
    await commitWorkspace(target, { trackState: true });
    if (targetSeq > lastCommittedSeq) lastCommittedSeq = targetSeq;
    if (scheduleSeq === targetSeq) {
      autosavePending = false;
    } else if (autosavePending && !autosaveQueued && !autosaveRunning) {
      autosaveQueued = true;
      queueMicrotask(() => {
        autosaveQueued = false;
        void drainAutosave();
      });
    }
  });
}

export function flushPendingSave(): Promise<void> {
  if (autosavePending && latestScheduled) {
    autosaveQueued = false;
    return drainAutosave();
  }
  return writerQueue;
}

export function resetStorageForTesting() {
  autosavePending = false;
  autosaveQueued = false;
  latestScheduled = null;
  scheduleSeq = 0;
  lastCommittedSeq = 0;
  dbPromise = undefined;
  expectedRev = 0;
  persistRequested = false;
  stagedPhotos.clear();
  stagedThumbnails.clear();
  stagedOnlyIds.clear();
  redundantIds.clear();
  saveState.set({ status: "saved" });
}
