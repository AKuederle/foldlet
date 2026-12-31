import { createHistory } from "./history";
import { ProjectStore } from "./projectStore";
import * as Either from "effect/Either";
import { observable } from "./observable";
import * as Effect from "effect/Effect";
import type { Project, Store, WorkspaceProject, PhotoRef } from "./domain";
import { schemaVersion } from "./domain";
import { openStored } from "./placements";
import { autosave, initial, referenceOf, restoreProject, snapshotOf } from "./projects";
import { setActiveProject } from "./storage";
import { runtime } from "./runtime";

export function editable(project: WorkspaceProject): project is Project {
  return (
    !("stored" in project) &&
    !("loading" in project) &&
    project.faces.every((face) => face.tiles.every((t) => t.empty || "img" in t))
  );
}

// The synchronous snapshot is the React boundary. Writes are accepted here even
// when React batches renders or the caller leaves the route immediately.
function createSession(catalog: WorkspaceProject[]) {
  // Opening a project is a local preference, not an edit to its document.
  try {
    const last = localStorage.getItem("fotoflex.activeProject");
    const index = catalog.findIndex((project) => project.id === last);
    if (index > 0) catalog.unshift(...catalog.splice(index, 1));
  } catch {
    // When storage is restricted, use the most recently modified document.
  }
  const state = observable(catalog);
  let active: string | undefined;
  let history = createHistory();
  const update: Store = (change) => {
    const projects = state.get();
    const next = typeof change === "function" ? change(projects) : change;
    if (next === projects) return;
    state.set(
      next.map((project) => {
        if (!editable(project) || projects.includes(project)) return project;
        // A direct placement and library membership are one atomic edit.
        const known = new Set(project.library.map((t) => t.id));
        const added: PhotoRef[] = [];
        for (const face of project.faces)
          for (const tile of face.tiles) {
            if (tile.empty || !tile.id || known.has(tile.id)) continue;
            added.push(referenceOf(tile));
            known.add(tile.id);
          }
        const accepted = added.length
          ? { ...project, library: [...added, ...project.library] }
          : project;
        autosave(accepted);
        return accepted;
      }),
    );
  };
  return {
    get: state.get,
    subscribe: state.subscribe,
    update,
    get history() {
      return history;
    },
    get active() {
      return active;
    },
    async open(id: string, signal: AbortSignal, draft?: WorkspaceProject) {
      // Inactive documents may have changed in another tab since startup.
      if (draft && "stored" in draft) throw Error("Expected a newly created project");
      const read = draft
        ? undefined
        : await runtime.runPromise(
            Effect.either(Effect.flatMap(ProjectStore, (store) => store.read(id))),
            { signal },
          );
      if (read && Either.isLeft(read)) throw read.left;
      const record = read?.right;
      const missing: PhotoRef[] = [];
      const source = draft ?? openStored(record!.project);
      const project =
        !record && editable(source)
          ? source
          : await runtime.runPromise(
              Effect.tryPromise(() =>
                restoreProject(source, (tile) => missing.push(referenceOf(tile))),
              ),
              { signal },
            );
      signal.throwIfAborted();
      // A cancelled restoration must leave the active project’s undo stack intact.
      history = createHistory();
      active = id;
      try {
        localStorage.setItem("fotoflex.activeProject", id);
      } catch {
        // IndexedDB can still be available without localStorage.
      }
      setActiveProject(id, record?.rev);
      // Release full-size render surfaces when leaving a project.
      const others = state
        .get()
        .filter((p) => p.id !== id)
        .map((p) =>
          "stored" in p
            ? p
            : { id: p.id, name: p.name, n: p.n, library: p.library, stored: snapshotOf(p) },
        );
      state.set([project, ...others]);
      if (
        !record ||
        record.project.schemaVersion !== schemaVersion ||
        JSON.stringify(record.project) !== JSON.stringify(snapshotOf(project))
      )
        autosave(project);
      return missing;
    },
  };
}

export function createApplication() {
  // An interrupted navigation releases only its wait. Initialization owns
  // the database and must never reset a live writer on a later navigation.
  let opening: Promise<ReturnType<typeof createSession>> | undefined;
  return {
    async catalog(signal: AbortSignal) {
      opening ??= initial()
        .then(createSession)
        .catch((error) => {
          opening = undefined;
          throw error;
        });
      const shared = opening;
      const result = await runtime.runPromise(
        Effect.either(Effect.tryPromise({ try: () => shared, catch: (error) => error })),
        { signal },
      );
      if (Either.isLeft(result)) throw result.left;
      return result.right;
    },
  };
}
