import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { getMeOptions } from "../api/gen/@tanstack/react-query.gen";
import { session } from "../features/auth/session";
import { useUser } from "../features/auth/useUser";
import { NotificationBell } from "../features/notifications/NotificationBell";
import { WorkspaceSwitcher } from "../features/workspaces/WorkspaceSwitcher";
import { Avatar } from "../ui/Avatar";
import { Button } from "../ui/Button";
import { Logo } from "../ui/brand/Logo";
import { Link } from "../ui/Link";

export function AppHeader() {
  const sessionUser = useUser();
  // The session holds the user from sign-in. GET /api/me shows later profile changes, such as a new avatar.
  const me = useQuery({
    ...getMeOptions(),
    enabled: sessionUser !== null,
    initialData: sessionUser ?? undefined,
  });
  const user = me.data ?? sessionUser;
  const { workspaceId } = useParams({ strict: false });
  return (
    <header className="border-line bg-surface sticky top-0 z-10 flex min-h-14 items-center justify-between gap-2 border-b px-3 sm:gap-4 sm:px-6">
      <nav
        aria-label="Main"
        className="flex min-w-0 items-center gap-1 sm:gap-3"
      >
        <Link
          to="/"
          aria-label="Mirro home"
          className="rounded-control focus-visible:ring-accent flex shrink-0 items-center p-1 outline-none focus-visible:ring-2"
        >
          <span className="sm:hidden">
            <Logo size={28} />
          </span>
          <span className="hidden sm:inline">
            <Logo size={28} wordmark />
          </span>
        </Link>
        <WorkspaceSwitcher currentId={workspaceId} />
      </nav>
      <div className="flex shrink-0 items-center gap-1 sm:gap-3">
        <NotificationBell />
        {user ? (
          <span className="hidden sm:inline-flex">
            <Avatar user={user} />
          </span>
        ) : null}
        {/* The local session ends even when the server call fails, so the failure needs no message. */}
        <Button
          variant="quiet"
          onPress={() => void session.signOut().catch(() => undefined)}
        >
          Sign out
        </Button>
      </div>
    </header>
  );
}
