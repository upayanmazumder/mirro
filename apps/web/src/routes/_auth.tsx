import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { useInstallOffer } from "../app/install";
import { usePushOffer } from "../app/pushOffer";
import { session } from "../features/auth/session";
import { NotificationEventsProvider } from "../features/realtime/useNotificationEvents";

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
  // One notification socket serves every signed-in page, so page changes do not reconnect it.
  component: SignedInLayout,
});

function SignedInLayout() {
  useInstallOffer();
  usePushOffer();
  return (
    <NotificationEventsProvider>
      <Outlet />
    </NotificationEventsProvider>
  );
}
