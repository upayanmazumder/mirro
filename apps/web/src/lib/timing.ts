// Timing helpers for debounced callbacks.
export type Debounced<TArgs extends unknown[]> = ((...args: TArgs) => void) & {
  cancel: () => void;
  flush: () => void;
};

/** Runs `fn` once input pauses for `ms`. `flush` runs a pending call now, for blur and Enter. */
export function debounce<TArgs extends unknown[]>(
  ms: number,
  fn: (...args: TArgs) => void,
): Debounced<TArgs> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: TArgs | undefined;

  const run = () => {
    timer = undefined;
    if (!pending) return;
    const args = pending;
    pending = undefined;
    fn(...args);
  };

  const debounced = (...args: TArgs) => {
    pending = args;
    clearTimeout(timer);
    timer = setTimeout(run, ms);
  };
  debounced.cancel = () => {
    clearTimeout(timer);
    timer = undefined;
    pending = undefined;
  };
  debounced.flush = () => {
    clearTimeout(timer);
    run();
  };
  return debounced;
}

/**
 * Runs `fn` at most once per `ms`. The first call runs at once, and the last call in a window runs at its end.
 * `flush` runs a pending call now, and `cancel` drops it.
 */
export function throttle<TArgs extends unknown[]>(
  ms: number,
  fn: (...args: TArgs) => void,
): Debounced<TArgs> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: TArgs | undefined;

  const run = () => {
    timer = undefined;
    if (!pending) return;
    const args = pending;
    pending = undefined;
    fn(...args);
    timer = setTimeout(run, ms);
  };

  const throttled = (...args: TArgs) => {
    pending = args;
    if (timer === undefined) run();
  };
  throttled.cancel = () => {
    clearTimeout(timer);
    timer = undefined;
    pending = undefined;
  };
  throttled.flush = () => {
    if (!pending) return;
    clearTimeout(timer);
    run();
  };
  return throttled;
}

/** Runs `fn` at most once per animation frame with the latest arguments. */
export function throttleRaf<TArgs extends unknown[]>(
  fn: (...args: TArgs) => void,
): Debounced<TArgs> {
  let frame: number | undefined;
  let pending: TArgs | undefined;

  const run = () => {
    frame = undefined;
    if (!pending) return;
    const args = pending;
    pending = undefined;
    fn(...args);
  };

  const throttled = (...args: TArgs) => {
    pending = args;
    frame ??= requestAnimationFrame(run);
  };
  throttled.cancel = () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    pending = undefined;
  };
  throttled.flush = () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    run();
  };
  return throttled;
}
