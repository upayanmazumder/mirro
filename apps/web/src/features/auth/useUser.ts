import { useSyncExternalStore } from "react";
import { session } from "./session";

export function useUser() {
  return useSyncExternalStore(session.subscribe, session.user);
}
