import { createRoot } from "react-dom/client";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { photoQueries } from "./thumbnails";
import { toast } from "sonner";
import { routeTree } from "./routeTree.gen";
if (import.meta.env.PROD && "serviceWorker" in navigator)
  navigator.serviceWorker
    .register("/sw.js")
    .catch(() => toast.warning("Offline startup unavailable."));

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
const router = createRouter({ routeTree });
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={photoQueries}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
);
