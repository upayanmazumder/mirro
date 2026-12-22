import { registerSW } from "virtual:pwa-register";
import { showToast } from "../ui/Toasts";

/** An open tab asks for a new version this often, so a long session still learns about a deploy. */
const CHECK_MS = 60 * 60 * 1000;

/**
 * Registers the service worker and offers each new version with a Reload button.
 * Mirro does not reload on its own, because the person may be typing.
 */
export function watchForUpdates(): void {
  const update = registerSW({
    onNeedRefresh() {
      showToast({
        title: "A new version of Mirro is ready.",
        description: "Your work is saved. Reload to start using it.",
        action: { label: "Reload", onAction: () => void update(true) },
        persistent: true,
      });
    },
    onRegisteredSW(_url, registration) {
      if (registration === undefined) return;
      setInterval(() => void registration.update(), CHECK_MS);
    },
  });
}
