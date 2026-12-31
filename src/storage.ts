import { observable } from "./observable.ts";
import * as Effect from "effect/Effect";
import * as Either from "effect/Either";
import type { StoredProject } from "./domain.ts";
import { runtime } from "./runtime.ts";
import {
  assetIds,
  ProjectStore,
  StorageError,
  WorkspaceConflict,
  closeDatabase,
  readPhoto as original,
  readThumbnail as preview,
  readPhotosBatch as originals,
  type SaveErrorKind,
  type Change,
} from "./projectStore.ts";

export { blockedMessage, storageBlocked, StorageError, WorkspaceConflict } from "./projectStore.ts";

export type SaveState =
  | { status: "saved" }
  | { status: "saving" }
  | { status: "conflict" }
  | { status: "error"; kind: SaveErrorKind; message: string };

export const saveState = observable<SaveState>({ status: "saved" });

const tabId =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);

let persistRequested = false;

const stagedPhotos = new Map<string, Blob>();
const stagedThumbnails = new Map<string, Blob>();

const discardListeners = new Set<(id: string) => void>();
const commitListeners = new Set<(ids: string[]) => void>();

export function onDiscard(listener: (id: string) => void) {
  discardListeners.add(listener);
  return () => discardListeners.delete(listener);
}

export function onCommit(listener: (ids: string[]) => void) {
  commitListeners.add(listener);
  return () => commitListeners.delete(listener);
}

export function stagePhoto(id: string, blob: Blob, thumb: Blob) {
  stagedPhotos.set(id, blob);
  stagedThumbnails.set(id, thumb);
}

export function isStaged(id: string): boolean {
  return stagedPhotos.has(id);
}

function requestPersistentStorage() {
  if (persistRequested) return;
  persistRequested = true;
  if (typeof navigator !== "undefined" && typeof navigator.storage?.persist === "function") {
    navigator.storage.persist().catch(() => {});
  }
}

export async function readPhoto(id: string) {
  return stagedPhotos.get(id) ?? original(id);
}

export async function readThumbnail(id: string) {
  return stagedThumbnails.get(id) ?? preview(id);
}

export async function readPhotosBatch(ids: string[]) {
  const local = new Map<string, Blob>();
  for (const id of ids) {
    const blob = stagedPhotos.get(id);
    if (blob) local.set(id, blob);
  }
  const remaining = ids.filter((id) => !local.has(id));
  if (remaining.length) for (const [id, blob] of await originals(remaining)) local.set(id, blob);
  return local;
}

export async function discardBlobs(ids: string[]) {
  for (const id of ids) {
    stagedPhotos.delete(id);
    stagedThumbnails.delete(id);
    for (const listener of discardListeners) listener(id);
  }
}

const channel =
  typeof window !== "undefined" && typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("fotoflex.workspace")
    : undefined;
if (import.meta.hot) import.meta.hot.dispose(() => channel?.close());

type Snapshot = Omit<Change, "expected">;
type Job = {
  kind: "autosave" | "explicit" | "retry";
  snapshot: Snapshot;
  done: PromiseWithResolvers<void>;
};

function capture(project: StoredProject, signal?: AbortSignal): Snapshot {
  const imports = new Map<string, Blob>();
  const thumbnails = new Map<string, Blob>();
  for (const id of assetIds(project)) {
    const blob = stagedPhotos.get(id);
    const thumb = stagedThumbnails.get(id);
    if (blob) imports.set(id, blob);
    if (thumb) thumbnails.set(id, thumb);
  }
  return { project, imports, thumbnails, signal };
}

// Exactly one drain owns a project's revision. Coalesce only adjacent autosaves.
// An explicit transaction (e.g. restore) is a barrier and never replaces an
// unsaved edit on failure. Retry reads the dirty snapshot inside the drain.
class ProjectWriter {
  rev: number;
  observed = 0;
  state: SaveState = { status: "saved" };
  private jobs: Job[] = [];
  private running = false;
  private current?: Job;
  private dirty?: Snapshot;
  private failure?: unknown;
  private last?: Promise<void>;
  readonly id: string;
  constructor(id: string, rev: number) {
    this.id = id;
    this.rev = rev;
  }
  setState(state: SaveState) {
    this.state = state;
    if (active === this.id) saveState.set(state);
  }
  schedule(kind: Job["kind"], snapshot: Snapshot) {
    const tail = this.jobs.at(-1);
    if (kind === "autosave" && tail?.kind === "autosave") {
      tail.snapshot = snapshot;
      return tail.done.promise;
    }
    const done = Promise.withResolvers<void>();
    this.jobs.push({ kind, snapshot, done });
    this.last = done.promise;
    if (!this.running) {
      this.running = true;
      if (this.state.status === "saved") this.setState({ status: "saving" });
      queueMicrotask(() => runtime.runFork(this.drain()));
    }
    return done.promise;
  }
  retry() {
    const snapshot = this.jobs.at(-1)?.snapshot ?? this.dirty;
    return snapshot ? this.schedule("retry", snapshot) : Promise.resolve();
  }
  async flush() {
    // A user can still edit while the navigation guard awaits a transaction.
    // Follow newer acknowledgements through the final accepted edit.
    while (this.running) {
      const pending = this.last;
      try {
        await pending;
      } catch (error) {
        if (pending === this.last) throw error;
      }
    }
    if (this.failure) throw this.failure;
  }
  private drain() {
    return Effect.gen(this, function* () {
      const store = yield* ProjectStore;
      while (this.jobs.length) {
        const job = (this.current = this.jobs.shift()!);
        const snapshot = job.kind === "retry" ? this.dirty : job.snapshot;
        if (!snapshot) {
          if (!this.jobs.length && this.state.status === "saving")
            this.setState({ status: "saved" });
          job.done.resolve();
          continue;
        }
        if (job.kind === "autosave") this.dirty = snapshot;
        const result = yield* Effect.either(store.commit({ ...snapshot, expected: this.rev }));
        if (Either.isLeft(result)) {
          const error = result.left;
          if (job.kind !== "explicit") this.failure = error;
          if (error instanceof WorkspaceConflict) this.setState({ status: "conflict" });
          else if (job.kind !== "explicit" && error instanceof StorageError) {
            this.setState({ status: "error", kind: error.kind, message: error.message });
          } else if (this.state.status === "saving" && !this.jobs.length)
            this.setState({ status: "saved" });
          job.done.reject(error);
          continue;
        }
        const { rev, removed } = result.right;
        this.failure = this.dirty = undefined;
        if (rev !== this.rev) {
          this.rev = rev;
          requestPersistentStorage();
          channel?.postMessage({ type: "saved", id: this.id, rev, tabId });
        }
        // Edits accepted while this transaction ran captured the same files.
        // Leave replacements and files reintroduced after deletion intact.
        for (const [id, blob] of snapshot.imports) {
          for (const queued of this.jobs) {
            if (queued.kind === "retry") continue;
            if (queued.snapshot.imports.get(id) !== blob) break;
            queued.snapshot.imports.delete(id);
            queued.snapshot.thumbnails.delete(id);
          }
        }
        const committed: string[] = [];
        for (const [id, blob] of snapshot.imports) {
          if (stagedPhotos.get(id) !== blob) continue;
          stagedPhotos.delete(id);
          stagedThumbnails.delete(id);
          committed.push(id);
        }
        if (committed.length) for (const listener of commitListeners) listener(committed);
        for (const id of removed) for (const listener of discardListeners) listener(id);
        this.setState({ status: this.jobs.length ? "saving" : "saved" });
        job.done.resolve();
      }
      this.current = undefined;
      this.running = false;
    }).pipe(
      // A defect in the adapter or an observer must not leave navigation waiting forever.
      Effect.onError(() =>
        Effect.sync(() => {
          const error = new StorageError("storage", "Could not finish saving. Retry the save.");
          this.failure = error;
          this.running = false;
          this.current?.done.reject(error);
          this.current = undefined;
          for (const job of this.jobs.splice(0)) {
            if (job.kind === "autosave") this.dirty = job.snapshot;
            job.done.reject(error);
          }
          this.setState({ status: "error", kind: error.kind, message: error.message });
        }),
      ),
      Effect.uninterruptible,
    );
  }
}

const writers = new Map<string, ProjectWriter>();
let active: string | undefined;
function writer(id: string) {
  let existing = writers.get(id);
  if (!existing) writers.set(id, (existing = new ProjectWriter(id, 0)));
  return existing;
}

export function setActiveProject(id: string, revision?: number) {
  // The navigation guard flushed this writer before we left its session.
  if (revision !== undefined) {
    const previous = writers.get(id);
    const next = new ProjectWriter(id, revision);
    next.observed = Math.max(previous?.observed ?? 0, previous?.rev ?? 0);
    if (next.observed > revision) next.state = { status: "conflict" };
    writers.set(id, next);
  }
  active = id;
  saveState.set(writer(id).state);
}

channel?.addEventListener("message", ({ data }) => {
  if (data?.type !== "saved" || data.tabId === tabId) return;
  const target = writers.get(data.id);
  if (target && data.rev > target.rev) {
    target.observed = Math.max(target.observed, data.rev);
    target.setState({ status: "conflict" });
  }
});

export async function loadWorkspace() {
  const result = await runtime.runPromise(
    Effect.either(Effect.flatMap(ProjectStore, (store) => store.list)),
  );
  if (Either.isLeft(result)) throw result.left;
  resetSession();
  for (const { project, rev } of result.right)
    writers.set(project.id, new ProjectWriter(project.id, rev));
  if (result.right.length) setActiveProject(result.right[0].project.id);
  return result.right.map((row) => row.project);
}

export function scheduleSave(project: StoredProject) {
  if (!active) setActiveProject(project.id);
  // Errors remain observable via saveState and flush even when no caller waits.
  void writer(project.id)
    .schedule("autosave", capture(project))
    .catch(() => {});
}

export function saveNow(project: StoredProject, signal?: AbortSignal) {
  if (!active) setActiveProject(project.id);
  return writer(project.id).schedule("explicit", capture(project, signal));
}

export function retrySave() {
  return active ? writer(active).retry() : Promise.resolve();
}

export async function flushPendingSave() {
  if (active) await writer(active).flush();
}

function resetSession() {
  writers.clear();
  active = undefined;
  stagedPhotos.clear();
  stagedThumbnails.clear();
  saveState.set({ status: "saved" });
}

export function resetStorageForTesting() {
  resetSession();
  closeDatabase();
  persistRequested = false;
}
