import { useRenderer } from '@opentui/react';
import { useEffect } from 'react';

import { type AppearanceClient, refreshAppearance } from './appearance';
import { useHex } from './colors';

// However often the terminal regains focus, Visor is asked at most this often.
const REFRESH_MS = 2000;

type Clock<Timer> = {
  now: () => number;
  setTimeout: (run: () => void, ms: number) => Timer;
  clearTimeout: (timer: Timer) => void;
};

const realClock: Clock<ReturnType<typeof setTimeout>> = {
  now: () => performance.now(),
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (timer) => clearTimeout(timer),
};

/**
 * Runs `read` when asked, at most once every `cooldownMs` and never two at once. A request that
 * comes while one is running or cooling down isn't lost: one more read follows, as soon as it may.
 */
export const throttledReads = <Timer>(
  read: () => Promise<void>,
  cooldownMs: number,
  clock: Clock<Timer>,
) => {
  let reading = false;
  let readAt = -Infinity;
  let queued = false;
  let timer: Timer | undefined;
  let stopped = false;

  const request = () => {
    if (stopped) return;

    if (reading) {
      queued = true;

      return;
    }

    const wait = readAt + cooldownMs - clock.now();

    if (wait > 0) {
      timer ??= clock.setTimeout(() => {
        timer = undefined;
        request();
      }, wait);

      return;
    }

    reading = true;
    readAt = clock.now();
    void read().finally(() => {
      reading = false;

      if (!queued) return;

      queued = false;
      request();
    });
  };

  const stop = () => {
    stopped = true;

    if (timer !== undefined) clock.clearTimeout(timer);
  };

  return { request, stop };
};

/**
 * Wears the owner's theme: reads it from Visor at start and whenever the terminal regains focus, as
 * it does after a change in the app, and fills the background with its panel. Views read the colours
 * as they render, so a new theme redraws them in place.
 */
export const useThemeSync = (client?: AppearanceClient) => {
  const { panel } = useHex();
  const renderer = useRenderer();

  useEffect(() => {
    renderer.setBackgroundColor(panel);
  }, [renderer, panel]);

  useEffect(() => {
    if (!client) return;

    const reads = throttledReads(() => refreshAppearance(client), REFRESH_MS, realClock);

    reads.request();
    renderer.on('focus', reads.request);

    return () => {
      renderer.off('focus', reads.request);
      reads.stop();
    };
  }, [client, renderer]);
};
