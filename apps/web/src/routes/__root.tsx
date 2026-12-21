import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
import { RouteFocus } from "../app/RouteFocus";
import { restoreSession } from "../features/auth/restore";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  beforeLoad: () => restoreSession(),
  component: () => (
    <>
      <RouteFocus />
      <Outlet />
    </>
  ),
});
