import { Debouncer } from '@tanstack/pacer/debouncer';

const watchers = new Set<() => void>();

const settle = new Debouncer(
  () => {
    for (const settled of watchers) settled();
  },
  { wait: 300 },
);

const moved = () => settle.maybeExecute();

export const watchSelection = (settled: () => void) => {
  if (!watchers.size) {
    document.addEventListener('selectionchange', moved);
    document.addEventListener('scroll', moved, true);
  }

  watchers.add(settled);

  return () => {
    watchers.delete(settled);

    if (watchers.size) return;

    settle.cancel();
    document.removeEventListener('selectionchange', moved);
    document.removeEventListener('scroll', moved, true);
  };
};
