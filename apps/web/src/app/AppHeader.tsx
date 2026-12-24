import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { getMeOptions } from "../api/gen/@tanstack/react-query.gen";
import { MOD } from "../lib/keys";
import { AccountMenu } from "../features/auth/AccountMenu";
import { useUser } from "../features/auth/useUser";
import { NotificationBell } from "../features/notifications/NotificationBell";
import { usePalette } from "../features/palette/PaletteProvider";
import { WorkspaceSwitcher } from "../features/workspaces/WorkspaceSwitcher";
import { Button } from "../ui/Button";
import { Kbd } from "../ui/Kbd";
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
  const { setOpen } = usePalette();
  return (
    <header className="border-line bg-surface sticky top-0 z-10 flex min-h-14 items-center gap-2 border-b px-3 sm:gap-4 sm:px-6">
      <nav
        aria-label="Main"
        className="flex min-w-0 flex-1 items-center gap-1 sm:gap-3"
      >
        <Link
          to="/"
          aria-label="Mirro home"
          className="rounded-control focus-visible:ring-accent flex shrink-0 items-center p-1 outline-none focus-visible:ring-2"
        >
          <span className="flex sm:hidden">
            <Logo size={28} />
          </span>
          <span className="hidden sm:flex">
            <Logo size={28} wordmark />
          </span>
        </Link>
        <WorkspaceSwitcher currentId={workspaceId} />
      </nav>
      <div className="flex shrink-0 items-center justify-end gap-1 sm:gap-2">
        <Button
          variant="secondary"
          aria-keyshortcuts={MOD === "⌘" ? "Meta+K" : "Control+K"}
          onPress={() => setOpen(true)}
          className="text-muted max-sm:size-10 max-sm:border-0 max-sm:px-0 sm:w-56 sm:justify-start sm:font-normal"
        >
          <Search aria-hidden size={18} />
          {/* Phones show only the icon. The word stays for screen readers, so the name matches on every screen. */}
          <span className="max-sm:sr-only">Search</span>
          <span aria-hidden className="ms-auto flex gap-1 max-sm:hidden">
            <Kbd>{MOD}</Kbd>
            <Kbd>K</Kbd>
          </span>
        </Button>
        <NotificationBell />
        {user ? <AccountMenu user={user} /> : null}
      </div>
    </header>
  );
}
