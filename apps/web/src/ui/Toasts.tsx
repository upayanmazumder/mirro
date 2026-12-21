import { X } from "lucide-react";
import {
  Button,
  Text,
  UNSTABLE_Toast as Toast,
  UNSTABLE_ToastContent as ToastContent,
  UNSTABLE_ToastQueue as ToastQueue,
  UNSTABLE_ToastRegion as ToastRegion,
} from "react-aria-components";

type ToastMessage = { title: string; description?: string };

/** One queue for the app, so a feature shows a toast without a provider of its own. */
export const toasts = new ToastQueue<ToastMessage>({ maxVisibleToasts: 3 });

export function showToast(message: ToastMessage) {
  toasts.add(message, { timeout: 6000 });
}

export function Toasts() {
  return (
    <ToastRegion
      queue={toasts}
      className="fixed end-4 bottom-4 z-30 flex flex-col gap-2 outline-none"
    >
      {({ toast }) => (
        <Toast
          toast={toast}
          className="rounded-control border-grid bg-rail text-ink flex w-80 items-start gap-2 border p-3 shadow-lg"
        >
          <ToastContent className="flex flex-1 flex-col gap-1">
            <Text slot="title" className="font-bold">
              {toast.content.title}
            </Text>
            {toast.content.description ? (
              <Text slot="description" className="text-sm">
                {toast.content.description}
              </Text>
            ) : null}
          </ToastContent>
          <Button
            slot="close"
            aria-label="Close the message"
            className="rounded-control hover:bg-grid p-1"
          >
            <X aria-hidden size={16} />
          </Button>
        </Toast>
      )}
    </ToastRegion>
  );
}
