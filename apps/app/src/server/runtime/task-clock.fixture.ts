import type { Harness } from '@earendil-works/pi-durable';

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
    next: () =>
      new Promise<void>((resolve) => {
        waiting.push(resolve);
      }),
  };
};
