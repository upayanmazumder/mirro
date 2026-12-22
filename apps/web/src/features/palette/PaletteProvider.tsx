import type { LucideIcon } from "lucide-react";
import {
  createContext,
  use,
  useEffect,
  useId,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { isTyping } from "../../lib/keys";

/** One row in the Actions section of the command palette. */
export interface PaletteAction {
  id: string;
  name: string;
  icon: LucideIcon;
  /** The key that does the same, shown at the end of the row. */
  shortcut?: string;
  onAction: () => void;
}

/**
 * Holds the actions that pages add, such as the board tools.
 * Pages register on every render, so the list changes only when an id or a name changes.
 * Each row calls the latest handler that its page registered.
 */
class ActionRegistry {
  private readonly entries = new Map<string, readonly PaletteAction[]>();
  private readonly listeners = new Set<() => void>();
  private signature = "";
  private snapshot: readonly PaletteAction[] = [];

  set(owner: string, actions: readonly PaletteAction[]): void {
    this.entries.set(owner, actions);
    this.publish();
  }

  delete(owner: string): void {
    this.entries.delete(owner);
    this.publish();
  }

  private latest(id: string): PaletteAction | undefined {
    for (const actions of this.entries.values()) {
      const action = actions.find((entry) => entry.id === id);
      if (action) return action;
    }
    return undefined;
  }

  private publish(): void {
    const all = [...this.entries.values()].flat();
    const signature = all
      .map(({ id, name, shortcut }) => `${id}\u0000${name}\u0000${shortcut}`)
      .join("\u0001");
    if (signature === this.signature) return;
    this.signature = signature;
    this.snapshot = all.map(({ id, name, icon, shortcut }) => ({
      id,
      name,
      icon,
      shortcut,
      onAction: () => this.latest(id)?.onAction(),
    }));
    for (const listener of this.listeners) listener();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  get = (): readonly PaletteAction[] => this.snapshot;
}

interface PaletteContextValue {
  isOpen: boolean;
  setOpen: (isOpen: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (isOpen: boolean) => void;
  registry: ActionRegistry;
}

const PaletteContext = createContext<PaletteContextValue | null>(null);

export function usePalette(): PaletteContextValue {
  const value = use(PaletteContext);
  if (value === null)
    throw new Error("usePalette needs a PaletteProvider above it.");
  return value;
}

/** Adds actions to the palette while the calling component shows, such as the board tools. */
export function usePaletteActions(actions: readonly PaletteAction[]): void {
  const { registry } = usePalette();
  const owner = useId();
  useEffect(() => {
    registry.set(owner, actions);
  });
  useEffect(() => () => registry.delete(owner), [owner, registry]);
}

/**
 * Opens the command palette with Ctrl K or ⌘ K from anywhere, and the shortcuts sheet with ? outside text fields.
 * The listener runs before the canvas keys, so the canvas ignores these keys.
 */
export function PaletteProvider({ children }: { children: ReactNode }) {
  const [isOpen, setOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [registry] = useState(() => new ActionRegistry());

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        setShortcutsOpen(false);
        setOpen((open) => !open);
      } else if (
        event.key === "?" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !isTyping(event.target)
      ) {
        event.preventDefault();
        setOpen(false);
        setShortcutsOpen(true);
      }
    };
    document.addEventListener("keydown", onKey, { capture: true });
    return () =>
      document.removeEventListener("keydown", onKey, { capture: true });
  }, []);

  const value = useMemo(
    () => ({ isOpen, setOpen, shortcutsOpen, setShortcutsOpen, registry }),
    [isOpen, shortcutsOpen, registry],
  );
  return <PaletteContext value={value}>{children}</PaletteContext>;
}
