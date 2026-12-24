import { useEffect } from "react";
import {
  MANUAL_HINT,
  closeInstallToasts,
  getInstallMode,
  promptInstall,
  showInstallToast,
  subscribeInstall,
} from "../lib/install";
import { isQuiet, startQuiet } from "../lib/quietPeriod";

const DISMISSED_KEY = "mirro.install-dismissed-at";

let key: string | null = null;
let dismissed = false;

/** Closes the toast without counting it as a dismissal, as when the person leaves the signed-in pages. It also closes the hint that `installMirro` opens. */
function hide(): void {
  key = null;
  closeInstallToasts();
}

function offer(): void {
  const mode = getInstallMode();
  if (mode === "none") {
    hide();
    return;
  }
  if (key !== null || dismissed || isQuiet(DISMISSED_KEY)) return;
  key = showInstallToast({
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
              startQuiet(DISMISSED_KEY);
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
      startQuiet(DISMISSED_KEY);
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
