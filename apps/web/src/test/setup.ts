import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// jsdom has no scrolling, and the router calls scrollTo after each navigation.
window.scrollTo = vi.fn();

afterEach(() => {
  cleanup();
});
