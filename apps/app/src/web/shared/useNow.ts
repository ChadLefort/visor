import { useSyncExternalStore } from 'react';

type Clock = { read: () => number; subscribe: (listener: () => void) => () => void };

const createClock = (every: number): Clock => {
  const listeners = new Set<() => void>();
  let now = Date.now();
  let timer: ReturnType<typeof setInterval> | undefined;

  const tick = () => {
    now = Date.now();

    for (const listener of listeners) listener();
  };

  return {
    read: () => {
      if (!timer && Date.now() - now >= every) now = Date.now();

      return now;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      timer ??= setInterval(tick, every);

      return () => {
        listeners.delete(listener);

        if (listeners.size) return;

        clearInterval(timer);
        timer = undefined;
      };
    },
  };
};

const clocks = new Map<number, Clock>();

const clockFor = (every: number) => {
  const clock = clocks.get(every) ?? createClock(every);

  clocks.set(every, clock);

  return clock;
};

export const useNow = (every = 30_000) => {
  const { read, subscribe } = clockFor(every);

  return useSyncExternalStore(subscribe, read, read);
};

export const forgetClocks = () => clocks.clear();
