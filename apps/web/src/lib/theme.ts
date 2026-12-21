export type ThemeChoice = "system" | "light" | "dark";
type Contrast = "normal" | "more";

// public/theme-init.js reads the same keys before the first paint.
const THEME_KEY = "mirro.theme";
const CONTRAST_KEY = "mirro.contrast";
const DARK_QUERY = "(prefers-color-scheme: dark)";

const listeners = new Set<() => void>();

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    // Storage can be blocked by the browser. The page then uses the defaults.
    return null;
  }
}

function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The choice still applies to this page when storage is blocked.
  }
}

// The page attribute holds the active choice, even when storage refused to keep it.
export function getTheme(): ThemeChoice {
  const value = document.documentElement.dataset.theme ?? stored(THEME_KEY);
  return value === "light" || value === "dark" ? value : "system";
}

export function setTheme(choice: ThemeChoice): void {
  store(THEME_KEY, choice);
  document.documentElement.dataset.theme = choice;
  for (const listener of listeners) listener();
}

export function getContrast(): Contrast {
  const value =
    document.documentElement.dataset.contrast ?? stored(CONTRAST_KEY);
  return value === "more" ? "more" : "normal";
}

export function setContrast(value: Contrast): void {
  store(CONTRAST_KEY, value);
  document.documentElement.dataset.contrast = value;
  for (const listener of listeners) listener();
}

/** The theme the page shows, with the system choice resolved. */
export function resolvedTheme(): "light" | "dark" {
  const choice = getTheme();
  if (choice !== "system") return choice;
  return matchMedia(DARK_QUERY).matches ? "dark" : "light";
}

/** Calls the listener after a theme or contrast change, including a change of the system theme. */
export function subscribeTheme(listener: () => void): () => void {
  const media = matchMedia(DARK_QUERY);
  listeners.add(listener);
  media.addEventListener("change", listener);
  return () => {
    listeners.delete(listener);
    media.removeEventListener("change", listener);
  };
}
