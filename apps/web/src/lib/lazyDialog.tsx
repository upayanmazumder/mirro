import {
  lazy,
  Suspense,
  useRef,
  type ComponentProps,
  type ComponentType,
  type ReactElement,
} from "react";

interface OpenProps {
  isOpen: boolean;
}

/**
 * Wraps a dialog so that its code loads from its own chunk and mounts on the first open.
 * It stays mounted afterwards, so closing keeps the exit animation.
 * `preload` starts the download without mounting, so the first open feels instant.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the dialog's own props type is read back through ComponentProps.
export function lazyDialog<C extends ComponentType<any>>(
  load: () => Promise<C>,
): ((props: ComponentProps<C> & OpenProps) => ReactElement | null) & {
  preload: () => void;
} {
  const Dialog = lazy(async () => ({ default: await load() })) as ComponentType<
    ComponentProps<C>
  >;
  function LazyDialog(props: ComponentProps<C> & OpenProps) {
    const opened = useRef(false);
    if (props.isOpen) opened.current = true;
    if (!opened.current) return null;
    return (
      <Suspense fallback={null}>
        <Dialog {...props} />
      </Suspense>
    );
  }
  LazyDialog.preload = () => void load();
  return LazyDialog;
}

/** Runs `task` when the browser is idle, or soon after when it has no idle callback. */
export function whenIdle(task: () => void): void {
  if ("requestIdleCallback" in window) window.requestIdleCallback(task);
  else setTimeout(task, 1000);
}
