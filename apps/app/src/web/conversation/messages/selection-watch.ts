import { Debouncer } from '@tanstack/pacer/debouncer';

const watchers = new Set<() => void>();

const settle = new Debouncer(
  () => {
    for (const settled of watchers) settled();
  },
  { wait: 300 },
);

const moved = () => settle.maybeExecute();

/**
 * Calls back once the selection stops moving. Every message shares one pair of document listeners
 * and one timer, rather than adding its own.
 */
export const watchSelection = (settled: () => void) => {
  // Scrolling moves the text under a button that stays put, so it finds its place again.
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
