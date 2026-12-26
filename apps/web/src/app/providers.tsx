import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { Analytics } from "@vercel/analytics/react";
import { useEffect } from "react";
import { session } from "../features/auth/session";
import { clearBoardCaches } from "../features/realtime/boardCache";
import { Toasts } from "../ui/Toasts";
import type { createAppRouter } from "./router";

type AppProps = {
  queryClient: QueryClient;
  router: ReturnType<typeof createAppRouter>;
};

export function App({ queryClient, router }: AppProps) {
  useEffect(
    () =>
      session.onSignedOut(() => {
        const next = router.state.location.href;
        // The open page keeps its data until the sign-in page replaces it.
        // A clear before that would make its queries ask again without a session and show the error page.
        void router
          .navigate({ to: "/login", search: { next }, replace: true })
          .finally(() => {
            queryClient.clear();
            void clearBoardCaches();
          });
      }),
    [queryClient, router],
  );
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toasts />
      <Analytics />
    </QueryClientProvider>
  );
}
