import { useEffect } from "react";
import {
  MANUAL_HINT,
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

let key: string | null = null;
let dismissed = false;

/** Closes the toast without counting it as a dismissal, as when the person leaves the signed-in pages. */
function hide(): void {
  const open = key;
  key = null;
  if (open !== null) toasts.close(open);
}

function offer(): void {
  const mode = getInstallMode();
  if (mode === "none") {
    hide();
    return;
  }
  if (key !== null || dismissed || recentlyDismissed()) return;
  key = showToast({
    title: "Install Mirro",
    description:
      mode === "manual"
        ? MANUAL_HINT
        : "Open Mirro from your home screen or dock, like other apps.",
    ...(mode === "prompt"
      ? {
          action: {
            label: "Install",
            // The dialog ends the install event, and the toast then closes without a dismissal, so the press counts here.
            onAction: () => {
              dismissed = true;
              rememberDismissal();
              void promptInstall();
            },
          },
        }
      : {}),
    persistent: true,
    onClose: () => {
      if (key === null) return;
      key = null;
      dismissed = true;
      rememberDismissal();
    },
  });
}

/**
 * Offers to install Mirro in a toast with an Install button, on signed-in pages only.
 * iPhone and iPad get the Share menu steps instead. The account menu and the
 * command palette keep an "Install Mirro" entry for later.
 */
export function useInstallOffer(): void {
  useEffect(() => {
    offer();
    const stop = subscribeInstall(offer);
    return () => {
      stop();
      hide();
    };
  }, []);
}
