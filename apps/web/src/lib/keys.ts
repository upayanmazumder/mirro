import { useMediaQuery } from "./useMediaQuery";

const isMac =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform);

/** The name of the key that goes with shortcut letters, as people see it on their keyboard. */
export const MOD = isMac ? "⌘" : "Ctrl";

/** Matches a device whose main input is a finger. The `touch:` CSS variant uses the same query. */
export const TOUCH_FIRST_QUERY = "(hover: none) and (pointer: coarse)";

/** True on a phone or tablet without a trackpad, where keyboard shortcuts have no use. */
export function useTouchFirst(): boolean {
  return useMediaQuery(TOUCH_FIRST_QUERY);
}

/** True when the key goes into a text field, so a page shortcut must leave it alone. */
export function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}
