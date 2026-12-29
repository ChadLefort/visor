import { afterEach, expect, it, setSystemTime } from 'bun:test';

import { keepLaunched } from './launches';

const VM = '/work/shop';
const HOUR = 60 * 60_000;

afterEach(() => {
  setSystemTime();
});

const connectedFor = async (
  hours: number,
  {
    busy = () => false,
    broken = () => false,
  }: { busy?: (hour: number) => boolean; broken?: (hour: number) => boolean } = {},
) => {
  const gone = new AbortController();
  const launched: number[] = [];
  const start = Date.now();
  let hour = 0;

  setSystemTime(start);

  await keepLaunched(VM, {
    signal: gone.signal,
    busy: async () => busy(hour),
    launch: async () => {
      launched.push(hour);

      if (broken(hour)) throw new Error('devvm failed');
    },
    pause: async (ms) => {
      hour += ms / HOUR;
      setSystemTime(start + hour * HOUR);

      if (hour > hours) gone.abort();
    },
  });

  return launched;
};

it('launches a connected VM again a day after it connected, and then once a day', async () => {
  const launched = await connectedFor(72);

  expect(launched).toEqual([24, 48, 72]);
});

it('waits with a launch until nothing works in the VM', async () => {
  const [first] = await connectedFor(48, { busy: (hour) => hour < 30 });

  expect(first).toBe(30);
});

it('tries a launch that failed again without waiting a day', async () => {
  expect((await connectedFor(30, { broken: (hour) => hour < 26 })).at(-1)).toBe(26);
});
