import { openStored } from "../placements";
import {
  createRootRouteWithContext,
  Navigate,
  stripSearchParams,
  useRouter,
} from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import type { Atom } from "@tanstack/react-store";
import { z } from "zod";
import { schemaVersion, type WorkspaceProject, type PhotoRef } from "../domain";
import { initial, restoreProject, referenceOf } from "../projects";
import { App, Opening } from "../App";

export interface RouterContext {
  queryClient: QueryClient;
  workspace: Atom<WorkspaceProject[]>;
}

const rootSearchSchema = z.object({
  guide: z.boolean().default(false).catch(false),
});

export const Route = createRootRouteWithContext<RouterContext>()({
  validateSearch: rootSearchSchema,
  search: {
    middlewares: [stripSearchParams({ guide: false })],
  },
  component: App,
  errorComponent: RootError,
  notFoundComponent: () => <Navigate to="/" replace />,
  pendingComponent: Opening,
  pendingMs: 150,
  staleTime: Infinity,
  preloadStaleTime: Infinity,
  async loader({ context }) {
    const unopened = await initial();
    const projects: WorkspaceProject[] = [...unopened];
    const missing: PhotoRef[] = [];
    if (unopened[0]?.stored.schemaVersion === schemaVersion) {
      const first = openStored(unopened[0].stored);
      projects[0] = await restoreProject(first, (item) => missing.push(referenceOf(item)));
    }
    context.workspace.set(projects);
    return { missing };
  },
});

function RootError({ error }: { error: unknown }) {
  const router = useRouter();
  return (
    <div className="loading" role="alert">
      <div>
        <p>{error instanceof Error ? error.message : "Could not open fotoflex."}</p>
        <button onClick={() => router.invalidate()}>Retry</button>
      </div>
    </div>
  );
}
