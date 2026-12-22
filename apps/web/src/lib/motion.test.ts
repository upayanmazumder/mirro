import { afterEach, describe, expect, it, vi } from "vitest";
import { animateIn } from "./motion";

const frames = [{ opacity: 0 }, { opacity: 1 }];

function element() {
  const el = document.createElement("div");
  const animate = vi.fn(() => ({}) as Animation);
  el.animate = animate;
  return { el, animate };
}

afterEach(() => vi.unstubAllGlobals());

describe("animateIn", () => {
  it("plays the keyframes", () => {
    const { el, animate } = element();
    expect(animateIn(el, frames, { duration: 160 })).not.toBeNull();
    expect(animate).toHaveBeenCalledOnce();
  });

  it("does not animate when the visitor asks for reduced motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const { el, animate } = element();
    expect(animateIn(el, frames, { duration: 160 })).toBeNull();
    expect(animate).not.toHaveBeenCalled();
  });

  it("ignores a missing element", () => {
    expect(animateIn(null, frames, { duration: 160 })).toBeNull();
  });
});
