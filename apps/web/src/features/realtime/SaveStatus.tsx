import {
  Check,
  CircleAlert,
  CloudOff,
  LoaderCircle,
  type LucideIcon,
} from "lucide-react";
import { useOnline } from "../../lib/useOnline";
import type { MirroProvider } from "./provider";
import { useConnection } from "./useBoardRealtime";

type State = "saved" | "connecting" | "reconnecting" | "offline" | "stopped";

const states: Record<
  State,
  { text: string; icon: LucideIcon; className: string }
> = {
  saved: { text: "Saved", icon: Check, className: "text-muted" },
  connecting: {
    text: "Connecting",
    icon: LoaderCircle,
    className: "text-muted motion-safe:[&>svg]:animate-spin",
  },
  reconnecting: {
    text: "Reconnecting. Your changes are kept on this device.",
    icon: LoaderCircle,
    className: "text-ink motion-safe:[&>svg]:animate-spin",
  },
  offline: {
    text: "Offline. Your changes are kept on this device.",
    icon: CloudOff,
    className: "text-ink",
  },
  stopped: {
    text: "This board is unavailable.",
    icon: CircleAlert,
    className: "text-danger",
  },
};

/** Tells the user whether their changes reached the server. Phones show the icon and keep the words for screen readers. */
export function SaveStatus({ provider }: { provider: MirroProvider }) {
  const { status, synced } = useConnection(provider);
  const online = useOnline();
  // A browser with a network and no socket means the server is the one that is out of reach.
  const state: State =
    status === "disconnected"
      ? online
        ? "reconnecting"
        : "offline"
      : status === "stopped"
        ? "stopped"
        : status === "connected" && synced
          ? "saved"
          : "connecting";
  const { text, icon: Icon, className } = states[state];
  return (
    <p
      role="status"
      className={`flex min-w-0 shrink items-center gap-1.5 text-sm ${className}`}
    >
      <Icon aria-hidden size={16} className="shrink-0" />
      <span className="truncate max-md:sr-only">{text}</span>
    </p>
  );
}
