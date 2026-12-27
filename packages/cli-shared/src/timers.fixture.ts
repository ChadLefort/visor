import { vi } from 'bun:test';
import { setImmediate } from 'node:timers';

export const advanceTime = async (milliseconds: number) => {
  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

  if (milliseconds === 0) vi.advanceTimersByTime(0);

  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

  for (let remaining = milliseconds; remaining > 0;) {
    const step = Math.min(remaining, 10);

    vi.advanceTimersByTime(step);
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
    remaining -= step;
  }
};
