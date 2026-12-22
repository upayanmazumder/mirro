import { useQuery } from "@tanstack/react-query";
import { getMeOptions } from "../../api/gen/@tanstack/react-query.gen";
import { Avatar } from "../../ui/Avatar";
import { Button } from "../../ui/Button";
import { Logo } from "../../ui/brand/Logo";
import { Link } from "../../ui/Link";
import { NotificationBell } from "../notifications/NotificationBell";
import { session } from "./session";
import { useUser } from "./useUser";

export function AppHeader() {
  const sessionUser = useUser();
  // The session holds the user from sign-in. GET /api/me shows later profile changes, such as a new avatar.
  const me = useQuery({
    ...getMeOptions(),
    enabled: sessionUser !== null,
    initialData: sessionUser ?? undefined,
  });
  const user = me.data ?? sessionUser;
  return (
    <header className="border-line bg-surface flex min-h-14 items-center justify-between gap-4 border-b px-4 sm:px-6">
      <nav aria-label="Main" className="flex items-center gap-4">
        <Link to="/" className="rounded-control flex items-center">
          <Logo size={28} wordmark />
        </Link>
      </nav>
      <div className="flex items-center gap-3">
        <NotificationBell />
        {user ? <Avatar user={user} /> : null}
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
