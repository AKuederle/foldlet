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
  const state = observable(catalog);
  let active: string | undefined;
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
    add: (project: WorkspaceProject) => state.set([...state.get(), project]),
    update,
    get active() {
      return active;
    },
    async open(id: string, signal: AbortSignal) {
      const target = state.get().find((p) => p.id === id);
      if (!target) throw new Error("Project not found on this device.");
      const missing: PhotoRef[] = [];
      const source = "stored" in target ? openStored(target.stored) : target;
      const project = editable(source)
        ? source
        : await runtime.runPromise(
            Effect.tryPromise(() =>
              restoreProject(source, (tile) => missing.push(referenceOf(tile))),
            ),
            { signal },
          );
      signal.throwIfAborted();
      active = id;
      setActiveProject(id);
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
        !("stored" in target) ||
        target.stored.schemaVersion !== schemaVersion ||
        JSON.stringify(target.stored) !== JSON.stringify(snapshotOf(project))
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
    catalog(signal: AbortSignal) {
      opening ??= initial()
        .then(createSession)
        .catch((error) => {
          opening = undefined;
          throw error;
        });
      const shared = opening;
      return runtime.runPromise(
        Effect.tryPromise(() => shared),
        { signal },
      );
    },
  };
}
