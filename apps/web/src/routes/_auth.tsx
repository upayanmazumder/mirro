import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { session } from "../features/auth/session";

/** Every page below this route needs a session. A signed-out visit to the home page shows the welcome page. */
export const Route = createFileRoute("/_auth")({
  beforeLoad: ({ location }) => {
    const user = session.user();
    if (!user) {
      if (location.pathname === "/") throw redirect({ to: "/welcome" });
      throw redirect({ to: "/login", search: { next: location.href } });
    }
    return { user };
  },
  component: Outlet,
});
