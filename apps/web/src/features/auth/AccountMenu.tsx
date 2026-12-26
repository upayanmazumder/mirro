import {
  Contrast,
  Download,
  Bell,
  Keyboard,
  LogOut,
  Palette,
  Settings,
  Share2,
  UserPen,
} from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { MenuTrigger } from "react-aria-components";
import type { User } from "../../api/gen";
import {
  setContrast,
  setTheme,
  useThemeChoices,
  type ThemeChoice,
} from "../../lib/theme";
import {
  getInstallMode,
  installMirro,
  subscribeInstall,
} from "../../lib/install";
import { Avatar } from "../../ui/Avatar";
import { Button } from "../../ui/Button";
import { Menu, MenuItem, MenuSection, SubmenuTrigger } from "../../ui/Menu";
import { Popover } from "../../ui/Popover";
import { Tooltip } from "../../ui/Tooltip";
import { useTouchFirst } from "../../lib/keys";
import { lazyDialog } from "../../lib/lazyDialog";
import { usePalette } from "../palette/PaletteProvider";
import { session } from "./session";

const ProfileDialog = lazyDialog(() =>
  import("./ProfileDialog").then((m) => m.ProfileDialog),
);

const themes: { id: ThemeChoice; name: string }[] = [
  { id: "system", name: "System" },
  { id: "light", name: "Light" },
  { id: "dark", name: "Dark" },
];

const CONTRAST = "contrast";

type AccountMenuProps = {
  user: User;
  /**
   * What opens the menu. A board header already shows the user's avatar in the people list,
   * so it uses a quiet gear button.
   */
  trigger?: "avatar" | "settings";
  /**
   * Adds a Share row. A phone board header has no room for the Share button, so the board passes this there.
   */
  onShare?: () => void;
  /** Adds a Notifications row. A phone board header has no room for the bell, so the board passes this there. */
  onNotifications?: () => void;
};

/** The header control for profile, theme, contrast, install, shortcuts, and sign out. */
export function AccountMenu({
  user,
  trigger = "avatar",
  onShare,
  onNotifications,
}: AccountMenuProps) {
  const { setShortcutsOpen } = usePalette();
  const { theme, more } = useThemeChoices();
  const installable =
    useSyncExternalStore(subscribeInstall, getInstallMode) !== "none";
  const touchFirst = useTouchFirst();
  const [editing, setEditing] = useState(false);

  return (
    <>
      <MenuTrigger>
        {trigger === "settings" ? (
          <Tooltip label="Settings" placement="bottom">
            <Button variant="quiet" isIconOnly aria-label="Settings">
              <Settings aria-hidden size={20} />
            </Button>
          </Tooltip>
        ) : (
          <Button
            variant="quiet"
            isIconOnly
            aria-label="Account"
            className="rounded-full"
          >
            <Avatar user={user} />
          </Button>
        )}
        <Popover placement="bottom end" className="w-72">
          <div className="border-line flex items-center gap-3 border-b px-4 py-3">
            <Avatar user={user} size={40} />
            <div className="flex min-w-0 flex-col">
              <span className="truncate font-bold">{user.name}</span>
              <span className="text-muted truncate text-sm">{user.email}</span>
            </div>
          </div>
          <Menu
            aria-label="Account"
            onAction={(key) => {
              if (key === "share") onShare?.();
              else if (key === "notifications") onNotifications?.();
              else if (key === "profile") setEditing(true);
              else if (key === "shortcuts") setShortcutsOpen(true);
              else if (key === "install") installMirro();
              // The local session ends even when the server call fails, so the failure needs no message.
              else if (key === "sign-out")
                void session.signOut().catch(() => undefined);
            }}
          >
            {onShare || onNotifications ? (
              <MenuSection aria-label="Board">
                {onShare ? (
                  <MenuItem id="share" textValue="Share">
                    <Share2 aria-hidden size={16} />
                    Share
                  </MenuItem>
                ) : null}
                {onNotifications ? (
                  <MenuItem id="notifications" textValue="Notifications">
                    <Bell aria-hidden size={16} />
                    Notifications
                  </MenuItem>
                ) : null}
              </MenuSection>
            ) : null}
            <MenuSection aria-label="Profile and look">
              <MenuItem id="profile" textValue="Edit profile">
                <UserPen aria-hidden size={16} />
                Edit profile
              </MenuItem>
              <SubmenuTrigger
                label={
                  <>
                    <Palette aria-hidden size={16} />
                    Theme
                  </>
                }
                textValue="Theme"
              >
                <MenuSection
                  aria-label="Theme"
                  selectionMode="single"
                  disallowEmptySelection
                  selectedKeys={[theme]}
                  onSelectionChange={(keys) => {
                    const [choice] = keys === "all" ? [] : [...keys];
                    if (choice !== undefined) setTheme(choice as ThemeChoice);
                  }}
                >
                  {themes.map((option) => (
                    <MenuItem key={option.id} id={option.id}>
                      {option.name}
                    </MenuItem>
                  ))}
                </MenuSection>
              </SubmenuTrigger>
            </MenuSection>
            <MenuSection
              aria-label="Display"
              selectionMode="multiple"
              selectedKeys={more ? [CONTRAST] : []}
              onSelectionChange={(keys) =>
                setContrast(
                  keys === "all" || keys.has(CONTRAST) ? "more" : "normal",
                )
              }
            >
              <MenuItem id={CONTRAST} textValue="High contrast" checkAt="end">
                <Contrast aria-hidden size={16} />
                High contrast
              </MenuItem>
            </MenuSection>
            <MenuSection aria-label="Help and sign out">
              {installable ? (
                <MenuItem id="install" textValue="Install Mirro">
                  <Download aria-hidden size={16} />
                  Install Mirro
                </MenuItem>
              ) : null}
              {touchFirst ? null : (
                <MenuItem id="shortcuts" textValue="Keyboard shortcuts">
                  <Keyboard aria-hidden size={16} />
                  Keyboard shortcuts
                </MenuItem>
              )}
              <MenuItem id="sign-out" textValue="Sign out">
                <LogOut aria-hidden size={16} />
                Sign out
              </MenuItem>
            </MenuSection>
          </Menu>
        </Popover>
      </MenuTrigger>
      <ProfileDialog user={user} isOpen={editing} onOpenChange={setEditing} />
    </>
  );
}
