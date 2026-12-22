const isMac =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform);

/** The name of the key that goes with shortcut letters, as people see it on their keyboard. */
export const MOD = isMac ? "⌘" : "Ctrl";

/** True when the key goes into a text field, so a page shortcut must leave it alone. */
export function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}
