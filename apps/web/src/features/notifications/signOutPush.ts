import { session } from "../auth/session";

/**
 * Ends this browser's push subscription at sign-out, so the next person on the device gets no
 * notifications for the last account. The server row stays, because the account can no longer
 * remove it. The push service then answers 410 and the API deletes the row.
 */
export function dropPushOnSignOut(): () => void {
  return session.onSignedOut(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
    void navigator.serviceWorker
      .getRegistration()
      .then((registration) => registration?.pushManager.getSubscription())
      .then((subscription) => subscription?.unsubscribe())
      .catch(() => undefined);
  });
}
