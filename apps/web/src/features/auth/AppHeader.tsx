import { Avatar } from "../../ui/Avatar";
import { Button } from "../../ui/Button";
import { Link } from "../../ui/Link";
import { session } from "./session";
import { useUser } from "./useUser";

export function AppHeader() {
  const user = useUser();
  return (
    <header className="flex items-center justify-between gap-4 border-b border-grid bg-rail px-6 py-2">
      <nav aria-label="Main" className="flex items-center gap-4">
        <Link to="/" className="text-xl font-bold">
          Mirro
        </Link>
        <Link to="/notifications">Notifications</Link>
      </nav>
      <div className="flex items-center gap-3">
        {user ? <Avatar user={user} /> : null}
        {/* The local session ends even when the server call fails, so the failure needs no message. */}
        <Button variant="quiet" onPress={() => void session.signOut().catch(() => undefined)}>
          Sign out
        </Button>
      </div>
    </header>
  );
}
