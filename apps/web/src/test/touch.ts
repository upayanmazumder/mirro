import { vi } from "vitest";
import { TOUCH_FIRST_QUERY } from "../lib/keys";

/** jsdom has no matchMedia. This stubs it so only the touch-first query matches, when `touch` is true. */
export function stubTouchFirst(touch: boolean): void {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: touch && query === TOUCH_FIRST_QUERY,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}
