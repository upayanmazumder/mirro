import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Preferences, PreferencesInput } from "../../api/gen";
import { setContrast, setTheme, themeStore } from "../../lib/theme";
import { syncPreferences } from "./preferences";

/** One device: a session that can sign in and out, and the account it talks to. */
function device(account: { saved: Preferences }) {
  let user: { id: string } | null = null;
  const listeners = new Set<() => void>();
  const save = vi.fn((preferences: PreferencesInput) => {
    account.saved = { ...preferences, saved: true };
    return Promise.resolve();
  });
  const stop = syncPreferences({
    user: () => user,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load: () => Promise.resolve(account.saved),
    save,
  });
  const set = (next: { id: string } | null) => {
    user = next;
    for (const listener of listeners) listener();
  };
  return {
    save,
    stop,
    signIn: () => set({ id: "u1" }),
    signOut: () => set(null),
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

let stops: (() => void)[] = [];

beforeEach(() => {
  localStorage.clear();
  themeStore.setState({ theme: "system", contrast: "system" });
});

afterEach(() => {
  for (const stop of stops) stop();
  stops = [];
});

describe("syncPreferences", () => {
  it("saves each choice to the account while signed in", async () => {
    const account = {
      saved: {
        theme: "system",
        contrast: "system",
        saved: false,
      } as Preferences,
    };
    const laptop = device(account);
    stops.push(laptop.stop);
    laptop.signIn();
    await settle();
    setContrast("more");
    expect(laptop.save).toHaveBeenLastCalledWith({
      theme: "system",
      contrast: "more",
    });
    expect(account.saved).toEqual({
      theme: "system",
      contrast: "more",
      saved: true,
    });
  });

  it("keeps the current look after sign-out", async () => {
    const account = {
      saved: {
        theme: "system",
        contrast: "system",
        saved: false,
      } as Preferences,
    };
    const laptop = device(account);
    stops.push(laptop.stop);
    laptop.signIn();
    await settle();
    setContrast("more");
    laptop.signOut();
    await settle();
    expect(themeStore.getState().contrast).toBe("more");
    expect(localStorage.getItem("mirro.contrast")).toBe("more");
    expect(document.documentElement.dataset.contrast).toBe("more");
  });

  it("restores the account value on another device at sign-in", async () => {
    const account = {
      saved: { theme: "dark", contrast: "more", saved: true } as Preferences,
    };
    setTheme("light");
    const phone = device(account);
    stops.push(phone.stop);
    phone.signIn();
    await settle();
    expect(themeStore.getState()).toMatchObject({
      theme: "dark",
      contrast: "more",
    });
    expect(localStorage.getItem("mirro.theme")).toBe("dark");
    expect(phone.save).not.toHaveBeenCalled();
  });

  it("keeps the device look when the account has nothing saved", async () => {
    const account = {
      saved: {
        theme: "system",
        contrast: "system",
        saved: false,
      } as Preferences,
    };
    setContrast("more");
    const laptop = device(account);
    stops.push(laptop.stop);
    laptop.signIn();
    await settle();
    expect(themeStore.getState().contrast).toBe("more");
    expect(laptop.save).toHaveBeenCalledWith({
      theme: "system",
      contrast: "more",
    });
    expect(account.saved).toMatchObject({ contrast: "more", saved: true });
  });

  it("keeps a choice made while the account value loads", async () => {
    const account = {
      saved: { theme: "dark", contrast: "more", saved: true } as Preferences,
    };
    const phone = device(account);
    stops.push(phone.stop);
    phone.signIn();
    setTheme("light");
    await settle();
    expect(themeStore.getState().theme).toBe("light");
  });

  it("does not save choices made while signed out", () => {
    const account = {
      saved: {
        theme: "system",
        contrast: "system",
        saved: false,
      } as Preferences,
    };
    const laptop = device(account);
    stops.push(laptop.stop);
    setTheme("dark");
    expect(laptop.save).not.toHaveBeenCalled();
  });
});
