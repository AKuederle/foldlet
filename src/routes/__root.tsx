import { createRootRoute, Navigate } from "@tanstack/react-router";
import { createAtom } from "@tanstack/react-store";
import type { WorkspaceProject, PhotoRef } from "../domain";
import { initial, restoreFaces, referenceOf } from "../projects";
import { App, Opening } from "../App";
export const Route = createRootRoute({
  component: App,
  notFoundComponent: () => <Navigate to="/" replace />,
  pendingComponent: Opening,
  pendingMs: 150,
  staleTime: Infinity,
  async loader() {
    const projects: WorkspaceProject[] = initial();
    const missing: PhotoRef[] = [];
    if (projects.length)
      projects[0] = {
        ...projects[0],
        faces: await restoreFaces(projects[0].faces, (item) => missing.push(referenceOf(item))),
      };
    // Keep a single editable workspace across all child routes.
    // The atom closes over its initial value, so seed large images after creation.
    const workspace = createAtom<WorkspaceProject[]>([]);
    workspace.set(projects);
    return { workspace, missing };
  },
});
