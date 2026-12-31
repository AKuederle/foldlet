// Stable snapshots for React.useSyncExternalStore. Updates are synchronous so
// navigation guards see accepted edits even before the next render.
export function observable<A>(value: A) {
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(next: A) {
      if (Object.is(value, next)) return;
      value = next;
      for (const listener of listeners) listener();
    },
  };
}
