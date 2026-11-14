import { expect, it } from 'bun:test';

import { throttledReads } from './useThemeSync';

// A clock the test moves by hand, firing timers whose time has come.
const manualClock = () => {
  let time = 0;
  let timers: { at: number; run: () => void; id: number }[] = [];
  let ids = 0;

  return {
    now: () => time,
    setTimeout: (run: () => void, ms: number) => {
      ids += 1;
      timers.push({ at: time + ms, run, id: ids });

      return ids;
    },
    clearTimeout: (timer: number) => {
      timers = timers.filter(({ id }) => id !== timer);
    },
    advance: (ms: number) => {
      time += ms;

      const due = timers.filter(({ at }) => at <= time);

      timers = timers.filter(({ at }) => at > time);

      for (const { run } of due) run();
    },
    pending: () => timers.length,
  };
};

// A read the test finishes when it chooses.
const reads = () => {
  const finishers: (() => void)[] = [];

  return {
    read: () =>
      new Promise<void>((resolve) => {
        finishers.push(resolve);
      }),
    count: () => finishers.length,
    finish: async () => {
      finishers.at(-1)?.();
      await Bun.sleep(0);
    },
  };
};

it('reads once more after focus that came while a read was still running', async () => {
  const clock = manualClock();
  const visor = reads();
  const { request } = throttledReads(visor.read, 2000, clock);

  request();
  request();
  request();
  expect(visor.count()).toBe(1);

  clock.advance(2500);
  await visor.finish();
  // Three focus events while reading make one more read, not three.
  expect(visor.count()).toBe(2);
});

it('reads once the cooldown ends after focus that came during it', async () => {
  const clock = manualClock();
  const visor = reads();
  const { request, stop } = throttledReads(visor.read, 2000, clock);

  request();
  await visor.finish();

  clock.advance(500);
  request();
  request();
  expect(visor.count()).toBe(1);
  expect(clock.pending()).toBe(1);

  clock.advance(1500);
  expect(visor.count()).toBe(2);

  await visor.finish();
  clock.advance(500);
  request();
  stop();
  clock.advance(2000);
  // Stopped with the shell, so the queued read never runs.
  expect(visor.count()).toBe(2);
});
