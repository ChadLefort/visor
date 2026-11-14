import type { Harness } from '@earendil-works/pi-durable';

// Move the Harness clock and wake sleeping tasks without changing their production intervals.
export const createTaskClock = () => {
  let offset = 0;
  const waiting: (() => void)[] = [];

  return {
    now: () => Date.now() + offset,
    start: (harness: Harness) => {
      const timer = setInterval(() => {
        offset += 1000;
        harness.resume();

        for (const woken of waiting.splice(0)) woken();
      }, 20);

      return () => clearInterval(timer);
    },
    /** Resolves once the clock has moved on and woken the Harness again. */
    next: () => new Promise<void>((resolve) => waiting.push(resolve)),
  };
};
