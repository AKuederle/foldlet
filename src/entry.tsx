import { createRoot } from "react-dom/client";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { createApplication } from "./session";
import { photoQueries } from "./thumbnails";
import { toast } from "sonner";
import { routeTree } from "./routeTree.gen";

if (import.meta.env.PROD && "serviceWorker" in navigator)
  navigator.serviceWorker
    .register("/sw.js")
    .catch(() => toast.warning("Offline startup unavailable."));

const router = createRouter({
  routeTree,
  context: { app: createApplication() },
  defaultPreload: "intent",
  defaultPreloadStaleTime: 0,
  Wrap: ({ children }) => (
    <QueryClientProvider client={photoQueries}>{children}</QueryClientProvider>
  ),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

createRoot(document.getElementById("root")!).render(<RouterProvider router={router} />);
