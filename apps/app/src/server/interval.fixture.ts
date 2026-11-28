import { spyOn } from 'bun:test';

// Capture a service's real timer callback while keeping interval control in the test.
export const fakeInterval = <T extends { start: () => Promise<unknown>; close: () => void }>(
  service: T,
) => {
  let callback: (() => Promise<void>) | undefined;
  let active = true;

  return {
    ...service,
    start: async () => {
      const set = globalThis.setInterval;

      const arm = (handler: TimerHandler, _delay?: number, ...args: unknown[]) => {
        if (typeof handler !== 'function') throw new Error('Expected an interval callback.');

        callback = async () => {
          await handler(...args);
        };

        const handle = set(() => {}, 2 ** 31 - 1);

        handle.unref();

        return handle;
      };

      const timer = spyOn(globalThis, 'setInterval').mockImplementation(
        arm as unknown as typeof setInterval,
      );

      try {
        await service.start();
      } finally {
        timer.mockRestore();
      }
    },
    close: () => {
      active = false;
      service.close();
    },
    fire: async () => {
      if (active) await callback?.();
    },
    scheduled: () => callback !== undefined,
  };
};
