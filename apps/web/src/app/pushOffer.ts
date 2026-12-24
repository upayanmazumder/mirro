import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import {
  devicePushQuery,
  useSetDevicePush,
} from "../features/notifications/useDevicePush";
import { installToastOpen, subscribeInstallToasts } from "../lib/install";
import { isQuiet, startQuiet } from "../lib/quietPeriod";
import { showToast, toasts } from "../ui/Toasts";

/** The offer waits this long after the signed-in pages load, so it does not compete with the first render. */
const DELAY_MS = 3000;
const DISMISSED_KEY = "mirro.push-offer-dismissed-at";

/**
 * Offers to turn on notifications on this device in a toast with a Turn on button, on signed-in pages only.
 * It shows only when push is available and off, and never beside the install toast.
 * The Notifications page keeps the switch for later.
 */
export function usePushOffer(): void {
  const queryClient = useQueryClient();
  const { mutate: setPush } = useSetDevicePush();

  useEffect(() => {
    if (isQuiet(DISMISSED_KEY)) return;
    let key: string | null = null;
    let stopped = false;
    let ready = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const show = () => {
      timer = undefined;
      if (stopped || key !== null || !ready || installToastOpen()) return;
      // The person can turn push on from the Notifications page while the offer waits.
      if (queryClient.getQueryData(devicePushQuery.queryKey) !== "off") return;
      key = showToast({
        title: "Turn on notifications",
        description:
          "See mentions and replies on this device, even when Mirro is closed.",
        action: {
          label: "Turn on",
          // The browser asks for permission only after this press.
          onAction: () =>
            setPush(true, {
              onSuccess: (state) => {
                if (state === "on")
                  showToast({
                    title: "Notifications are on.",
                    tone: "success",
                  });
                else if (state === "blocked")
                  showToast({
                    title:
                      "Notifications are blocked. Allow them in your browser settings.",
                    tone: "danger",
                  });
              },
            }),
        },
        persistent: true,
        // The Turn on button closes the toast too, so pressing it also starts the quiet period.
        onClose: () => {
          if (key === null) return;
          key = null;
          startQuiet(DISMISSED_KEY);
        },
      });
    };

    // An install toast can close inside its own close handler, so the offer waits one tick to open its toast.
    const stopInstall = subscribeInstallToasts(() => {
      timer ??= setTimeout(show, 0);
    });

    const start = setTimeout(() => {
      queryClient
        .query(devicePushQuery)
        // An error, such as no service worker in development, shows nothing.
        .then(
          () => {
            ready = true;
            show();
          },
          () => undefined,
        );
    }, DELAY_MS);

    return () => {
      stopped = true;
      clearTimeout(start);
      clearTimeout(timer);
      stopInstall();
      // Closing the toast because the person left the signed-in pages is no dismissal.
      const open = key;
      key = null;
      if (open !== null) toasts.close(open);
    };
  }, [queryClient, setPush]);
}
