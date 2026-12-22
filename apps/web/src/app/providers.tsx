import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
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
        queryClient.clear();
        void clearBoardCaches();
        const next = router.state.location.href;
        void router.navigate({ to: "/login", search: { next } });
      }),
    [queryClient, router],
  );
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toasts />
    </QueryClientProvider>
  );
}
