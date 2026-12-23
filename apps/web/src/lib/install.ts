import { showToast } from "../ui/Toasts";

/** Chrome and Edge fire this event when the app can be installed. It is not in the DOM types yet. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/**
 * How this browser installs Mirro. `prompt` opens the browser's own dialog.
 * `manual` means iPhone and iPad, which fire no install event and install from the Share menu.
 */
export type InstallMode = "prompt" | "manual" | "none";

/** The steps on iPhone and iPad, where Safari and the other browsers install from the Share menu. */
export const MANUAL_HINT = "Tap Share, then Add to Home Screen.";

let deferred: InstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

function standalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    nav.standalone === true ||
    window.matchMedia("(display-mode: standalone)").matches
  );
}

// iPadOS reports a Mac user agent, so touch points tell an iPad from a Mac.
function apple(): boolean {
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1)
  );
}

/**
 * Keeps the install event for later. It runs before the first render,
 * because the browser can fire the event soon after the page loads.
 */
export function captureInstall(): void {
  window.addEventListener("beforeinstallprompt", (event) => {
    // Without this call the browser shows its own banner, and the app cannot show the prompt later.
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    installed = true;
    notify();
  });
}

export function getInstallMode(): InstallMode {
  if (installed || standalone()) return "none";
  if (deferred !== null) return "prompt";
  return apple() ? "manual" : "none";
}

export function subscribeInstall(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Opens the browser's install dialog. The event works once, so a second call does nothing. */
export async function promptInstall(): Promise<void> {
  const event = deferred;
  if (event === null) return;
  deferred = null;
  notify();
  await event.prompt();
  await event.userChoice;
}

/** Installs Mirro, or tells iPhone and iPad users how, because their browsers have no install dialog. */
export function installMirro(): void {
  if (getInstallMode() === "manual") {
    showToast({
      title: "Install Mirro",
      description: MANUAL_HINT,
      persistent: true,
    });
    return;
  }
  void promptInstall();
}
