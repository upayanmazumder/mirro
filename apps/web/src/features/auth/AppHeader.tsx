import { useQuery } from "@tanstack/react-query";
import { getMeOptions } from "../../api/gen/@tanstack/react-query.gen";
import { Avatar } from "../../ui/Avatar";
import { Button } from "../../ui/Button";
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
    <header className="border-grid bg-rail flex items-center justify-between gap-4 border-b px-6 py-2">
      <nav aria-label="Main" className="flex items-center gap-4">
        <Link to="/" className="text-xl font-bold">
          Mirro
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
