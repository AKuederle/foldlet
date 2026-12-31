import {
  createRootRouteWithContext,
  Navigate,
  stripSearchParams,
  useRouter,
} from "@tanstack/react-router";
import type { createApplication } from "../session";
import { App, Opening } from "../App";

export interface RouterContext {
  app: ReturnType<typeof createApplication>;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  validateSearch: (input): { guide?: boolean } => ({ guide: input.guide === true }),
  search: {
    middlewares: [stripSearchParams<{ guide?: boolean }>({ guide: false })],
  },
  component: App,
  errorComponent: RootError,
  notFoundComponent: () => <Navigate to="/" replace />,
  pendingComponent: Opening,
  pendingMs: 150,
  staleTime: Infinity,
  preloadStaleTime: Infinity,
  loader: ({ context, abortController }) => context.app.catalog(abortController.signal),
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
