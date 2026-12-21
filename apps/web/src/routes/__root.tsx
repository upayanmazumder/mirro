import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
import { loadClientConfig } from "../api/client";
import { RouteFocus } from "../app/RouteFocus";
import { restoreSession } from "../features/auth/restore";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()(
  {
    beforeLoad: async ({ context }) => {
      await loadClientConfig(context.queryClient);
      await restoreSession();
    },
    component: () => (
      <>
        <RouteFocus />
        <Outlet />
      </>
    ),
  },
);
