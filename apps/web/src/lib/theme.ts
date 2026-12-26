import { useStore } from "zustand";
import { persist, type PersistStorage } from "zustand/middleware";
import { createStore } from "zustand/vanilla";

export type ThemeChoice = "system" | "light" | "dark";
export type ContrastChoice = "system" | "normal" | "more";

type Choices = { theme: ThemeChoice; contrast: ContrastChoice };

type ThemeState = Choices & {
  /** The device asks for a dark theme. */
  systemDark: boolean;
  /** The device asks for more contrast. */
  systemMore: boolean;
};

// public/theme-init.js reads the same keys before the first paint, so each key holds a plain string.
const THEME_KEY = "mirro.theme";
const CONTRAST_KEY = "mirro.contrast";
const DARK_QUERY = "(prefers-color-scheme: dark)";
const MORE_QUERY = "(prefers-contrast: more)";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    // Storage can be blocked by the browser. The page then uses the defaults.
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The choice still applies to this page when storage is blocked.
  }
}

function themeChoice(value: unknown): ThemeChoice {
  return value === "light" || value === "dark" ? value : "system";
}

function contrastChoice(value: unknown): ContrastChoice {
  return value === "normal" || value === "more" ? value : "system";
}

// The two keys stay separate strings rather than the one JSON value that persist writes by default.
const storage: PersistStorage<Choices> = {
  getItem: () => ({
    state: {
      theme: themeChoice(read(THEME_KEY)),
      contrast: contrastChoice(read(CONTRAST_KEY)),
    },
    version: 0,
  }),
  setItem: (_, { state }) => {
    write(THEME_KEY, state.theme);
    write(CONTRAST_KEY, state.contrast);
  },
  removeItem: () => undefined,
};

function matches(query: string): boolean {
  return typeof matchMedia === "function" && matchMedia(query).matches;
}

/** The one owner of the theme and contrast choices in this tab. */
export const themeStore = createStore<ThemeState>()(
  persist(
    (): ThemeState => ({
      theme: "system",
      contrast: "system",
      systemDark: matches(DARK_QUERY),
      systemMore: matches(MORE_QUERY),
    }),
    {
      name: THEME_KEY,
      storage,
      partialize: ({ theme, contrast }) => ({ theme, contrast }),
    },
  ),
);

export function resolvedTheme(state = themeStore.getState()): "light" | "dark" {
  if (state.theme !== "system") return state.theme;
  return state.systemDark ? "dark" : "light";
}

export function resolvedContrast(
  state = themeStore.getState(),
): "normal" | "more" {
  if (state.contrast !== "system") return state.contrast;
  return state.systemMore ? "more" : "normal";
}

function applyToPage(state: ThemeState): void {
  const root = document.documentElement;
  root.dataset.theme = state.theme;
  root.dataset.contrast = resolvedContrast(state);
}

// This listener comes first, so every later listener reads the CSS variables of the new look.
themeStore.subscribe(applyToPage);

const choiceListeners = new Set<(choices: Choices) => void>();

function choose(change: Partial<Choices>): void {
  themeStore.setState(change);
  const { theme, contrast } = themeStore.getState();
  for (const listener of choiceListeners) listener({ theme, contrast });
}

export function setTheme(theme: ThemeChoice): void {
  choose({ theme });
}

export function setContrast(contrast: ContrastChoice): void {
  choose({ contrast });
}

/** Applies choices that came from the account. They do not count as a new choice. */
export function adoptChoices(choices: Choices): void {
  themeStore.setState({
    theme: themeChoice(choices.theme),
    contrast: contrastChoice(choices.contrast),
  });
}

/** Calls the listener when the person picks a theme or contrast in this tab. */
export function onChoice(listener: (choices: Choices) => void): () => void {
  choiceListeners.add(listener);
  return () => {
    choiceListeners.delete(listener);
  };
}

/** The theme choice and whether the page shows more contrast. */
export function useThemeChoices(): { theme: ThemeChoice; more: boolean } {
  const theme = useStore(themeStore, (state) => state.theme);
  const more = useStore(
    themeStore,
    (state) => resolvedContrast(state) === "more",
  );
  return { theme, more };
}

/** Follows the device settings and the other tabs. Returns a function that stops. */
export function startTheme(): () => void {
  const stops: (() => void)[] = [];
  const follow = (query: string, key: "systemDark" | "systemMore") => {
    if (typeof matchMedia !== "function") return;
    const media = matchMedia(query);
    const update = () => themeStore.setState({ [key]: media.matches });
    update();
    media.addEventListener("change", update);
    stops.push(() => media.removeEventListener("change", update));
  };
  follow(DARK_QUERY, "systemDark");
  follow(MORE_QUERY, "systemMore");
  // Another tab wrote new choices. A null key means that tab cleared all storage.
  const onStorage = (event: StorageEvent) => {
    if (
      event.key === THEME_KEY ||
      event.key === CONTRAST_KEY ||
      event.key === null
    )
      void themeStore.persist.rehydrate();
  };
  window.addEventListener("storage", onStorage);
  stops.push(() => window.removeEventListener("storage", onStorage));
  applyToPage(themeStore.getState());
  return () => {
    for (const stop of stops) stop();
  };
}
