import {
  MANUAL_HINT,
  captureInstall,
  getInstallMode,
  promptInstall,
  subscribeInstall,
} from "../lib/install";
import { showToast, toasts } from "../ui/Toasts";

/** After someone closes the install toast, it stays away this long. */
const QUIET_MS = 14 * 24 * 60 * 60 * 1000;
const DISMISSED_KEY = "mirro.install-dismissed-at";

function recentlyDismissed(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISSED_KEY));
    return at > 0 && Date.now() - at < QUIET_MS;
  } catch {
    // Blocked storage shows the toast on each visit rather than never.
    return false;
  }
}

function rememberDismissal(): void {
  try {
    localStorage.setItem(DISMISSED_KEY, String(Date.now()));
  } catch {
    // Blocked storage only means the toast returns on the next visit.
  }
}

/**
 * Offers to install Mirro once per visit, in a toast with an Install button.
 * iPhone and iPad get the Share menu steps instead. The account menu and the
 * command palette keep an "Install Mirro" entry for later.
 */
export function watchForInstall(): void {
  captureInstall();
  let key: string | null = null;
  const show = () => {
    const mode = getInstallMode();
    if (mode === "none") {
      if (key !== null) toasts.close(key);
      return;
    }
    if (key !== null || recentlyDismissed()) return;
    key = showToast({
      title: "Install Mirro",
      description:
        mode === "manual"
          ? MANUAL_HINT
          : "Open Mirro from your home screen or dock, like other apps.",
      ...(mode === "prompt"
        ? { action: { label: "Install", onAction: () => void promptInstall() } }
        : {}),
      persistent: true,
      onClose: rememberDismissal,
    });
  };
  subscribeInstall(show);
  show();
}
