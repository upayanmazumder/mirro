import type { MirroProvider } from "./provider";
import { useConnection } from "./useBoardRealtime";

const messages = {
  connecting: "Connecting.",
  loading: "Loading the board.",
  connected: "",
  disconnected:
    "You are offline. Your changes stay on this device and sync when you reconnect.",
  stopped: "This board is not available. Your changes do not sync.",
} as const;

export function ConnectionStatus({ provider }: { provider: MirroProvider }) {
  const { status, synced } = useConnection(provider);
  const key = status === "connected" && !synced ? "loading" : status;
  const message = messages[key];
  return (
    <p
      role="status"
      className={
        status === "disconnected" || status === "stopped"
          ? "text-sm"
          : "sr-only"
      }
    >
      {message}
    </p>
  );
}
