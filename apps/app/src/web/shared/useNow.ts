import { useSyncExternalStore } from 'react';

type Clock = { read: () => number; subscribe: (listener: () => void) => () => void };

const clocks = new Map<number, Clock>();

// oxlint-disable-next-line visor/comments -- React Strict Mode resubscribes after unmount
// A clock leaves once nothing watches it, so the next to read one starts from now. React's Strict
// Mode subscribes again after unsubscribing a component it has just mounted, which brings it back.
const createClock = (every: number): Clock => {
  const listeners = new Set<() => void>();
  let now = Date.now();
  let timer: ReturnType<typeof setInterval> | undefined;

  const tick = () => {
    now = Date.now();

    for (const listener of listeners) listener();
  };

  const clock: Clock = {
    read: () => {
      if (!timer && Date.now() - now >= every) now = Date.now();

      return now;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      timer ??= setInterval(tick, every);

      if (!clocks.has(every)) clocks.set(every, clock);

      return () => {
        listeners.delete(listener);

        if (listeners.size) return;

        clearInterval(timer);
        timer = undefined;

        if (clocks.get(every) === clock) clocks.delete(every);
      };
    },
  };

  return clock;
};

const clockFor = (every: number) => {
  const clock = clocks.get(every) ?? createClock(every);

  clocks.set(every, clock);

  return clock;
};

export const useNow = (every = 30_000) => {
  const { read, subscribe } = clockFor(every);

  return useSyncExternalStore(subscribe, read, read);
};
