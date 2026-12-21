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
