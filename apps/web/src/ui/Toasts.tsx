import {
  CircleAlert,
  CircleCheck,
  Info,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  Button,
  Text,
  UNSTABLE_Toast as Toast,
  UNSTABLE_ToastContent as ToastContent,
  UNSTABLE_ToastQueue as ToastQueue,
  UNSTABLE_ToastRegion as ToastRegion,
} from "react-aria-components";

type Tone = "neutral" | "success" | "danger";

type ToastMessage = {
  title: string;
  description?: string;
  tone?: Tone;
  /**
   * One button in the toast, such as Undo. Pressing it also closes the toast.
   * It sits under the description when there is one, so the text keeps the full width.
   */
  action?: { label: string; onAction: () => void };
  /** Stays until the person acts or closes it, for news that does not expire. */
  persistent?: boolean;
  /** Runs once the toast closes, by any button or by its timeout. */
  onClose?: () => void;
};

const tones: Record<Tone, { icon: LucideIcon; color: string }> = {
  neutral: { icon: Info, color: "text-muted" },
  success: { icon: CircleCheck, color: "text-success" },
  danger: { icon: CircleAlert, color: "text-danger" },
};

/** Toasts with a button stay longer, so people have time to reach it. */
const TIMEOUT = 6000;
const ACTION_TIMEOUT = 10000;

/** One queue for the app, so a feature shows a toast without a provider of its own. */
export const toasts = new ToastQueue<ToastMessage>({ maxVisibleToasts: 3 });

/** Returns the toast's key, so the caller can close it with `toasts.close`. */
export function showToast(message: ToastMessage): string {
  const { onClose } = message;
  return toasts.add(message, {
    ...(message.persistent
      ? {}
      : { timeout: message.action ? ACTION_TIMEOUT : TIMEOUT }),
    ...(onClose === undefined ? {} : { onClose }),
  });
}

export function Toasts() {
  return (
    <ToastRegion
      queue={toasts}
      className="fixed end-4 bottom-4 z-30 flex flex-col gap-2 outline-none"
    >
      {({ toast }) => {
        const { title, description, tone = "neutral", action } = toast.content;
        const { icon: Icon, color } = tones[tone];
        const actionButton = action ? (
          <Button
            onPress={() => {
              action.onAction();
              toasts.close(toast.key);
            }}
            className={`rounded-control text-accent hovered:bg-accent-soft min-h-8 px-2 font-bold pointer-coarse:min-h-11 ${description ? "-ms-2 mt-1 self-start" : ""}`}
          >
            {action.label}
          </Button>
        ) : null;
        return (
          <Toast
            toast={toast}
            className="rounded-card border-line bg-surface text-ink shadow-float motion-rise flex w-96 max-w-[calc(100vw-2rem)] items-start gap-3 border p-3"
          >
            <Icon
              aria-hidden
              size={20}
              className={`mt-0.5 shrink-0 ${color}`}
            />
            <ToastContent className="flex flex-1 flex-col gap-1">
              <Text slot="title" className="font-bold">
                {title}
              </Text>
              {description ? (
                <Text slot="description" className="text-muted text-sm">
                  {description}
                </Text>
              ) : null}
              {description ? actionButton : null}
            </ToastContent>
            {description ? null : actionButton}
            <Button
              slot="close"
              aria-label="Close the message"
              className="rounded-control text-muted hovered:bg-line/60 grid size-8 shrink-0 place-items-center pointer-coarse:size-11"
            >
              <X aria-hidden size={16} />
            </Button>
          </Toast>
        );
      }}
    </ToastRegion>
  );
}
