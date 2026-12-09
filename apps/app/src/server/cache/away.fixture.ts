import { expect, vi } from 'bun:test';

import { BRIEF_CALL_MS } from '~/server/link/peer-call';

const STEP_MS = 250;

// oxlint-disable-next-line visor/comments -- the away watch polls every 30 s
// A peer that's back may still read as away until the watch asks again, at most 30 s on.
const BACK_WITHIN_MS = 30_000 + BRIEF_CALL_MS;

const flush = async () => {
  for (let tick = 0; tick < 200; tick += 1) await Promise.resolve();
};

type Poll<T> = { at: number; answer: T; waited: boolean };

export const awayClock = () => {
  vi.useFakeTimers();

  const start = Date.now();
  const elapsed = () => Date.now() - start;

  const poll = async <T>(
    polls: readonly number[],
    ask: () => Promise<T>,
    moved: (ms: number) => void = () => {},
  ) => {
    const found: Poll<T>[] = [];

    const step = async (ms: number) => {
      vi.advanceTimersByTime(ms);
      moved(ms);
      await flush();
    };

    try {
      moved(0);

      for (const at of polls) {
        while (elapsed() < at) await step(Math.min(STEP_MS, at - elapsed()));

        let answer: { value: T } | undefined;

        const asked = Date.now();

        void ask().then((value) => {
          answer = { value };
        });
        await flush();

        while (answer === undefined) await step(STEP_MS);

        found.push({ at, answer: answer.value, waited: Date.now() - asked >= BRIEF_CALL_MS });
      }
    } finally {
      vi.useRealTimers();
    }

    return found;
  };

  return { elapsed, poll };
};

export const every = (ms: number, until: number) =>
  Array.from({ length: Math.floor(until / ms) + 1 }, (_, index) => index * ms);

export const downFirst = (at: number) => at >= 40_000;

export const flapping = (at: number) => (at >= 40_000 && at < 100_000) || at >= 170_000;

const settled = (up: (at: number) => boolean, at: number, freshMs: number) => {
  const lag = up(at) ? BACK_WITHIN_MS : freshMs;

  for (let past = Math.max(0, at - lag); past <= at; past += STEP_MS) {
    if (up(past) !== up(at)) return false;
  }

  return true;
};

export const expectRecovery = (
  up: (at: number) => boolean,
  found: { at: number; online: boolean; waited: boolean }[],
  { downs, freshMs }: { downs: number; freshMs: number },
) => {
  for (const poll of found) {
    if (settled(up, poll.at, freshMs)) {
      expect({ at: poll.at, online: poll.online }).toEqual({ at: poll.at, online: up(poll.at) });
    }
  }

  expect(found.filter(({ waited }) => waited).length).toBeLessThanOrEqual(downs);
};
