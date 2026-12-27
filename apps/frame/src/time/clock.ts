import { useSyncExternalStore } from 'react';

const MINUTE = 60_000;

const floorMinute = (ms: number) => ms - (ms % MINUTE);

let minute = floorMinute(Date.now());
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

const tick = () => {
  const next = floorMinute(Date.now());

  if (next !== minute) {
    minute = next;

    for (const listener of listeners) listener();
  }

  schedule();
};

const schedule = () => {
  if (timer !== undefined) clearTimeout(timer);

  timer = listeners.size ? setTimeout(tick, MINUTE - (Date.now() % MINUTE) + 50) : undefined;
};

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && listeners.size) tick();
  });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);

  if (listeners.size === 1) tick();

  return () => {
    listeners.delete(listener);

    if (!listeners.size) schedule();
  };
};

export const useMinute = () => useSyncExternalStore(subscribe, () => minute);

export const useMinuteSelect = <T>(select: (current: number) => T) =>
  useSyncExternalStore(subscribe, () => select(minute));
