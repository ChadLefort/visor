import type { FrameForecast } from '@visor/shared/frame';

/** How long the forecast stays followed after the last ask: a few of Home's polls. */
const HOLD_MS = 5 * 60_000;
/** The longest the first ask waits for Home Assistant to answer for the hours and days. */
const WAIT_MS = 3000;

type ForecastSource = {
  snapshot: () => FrameForecast;
  /** Settles once Home Assistant has answered for each forecast type, with one or without. */
  answered: () => Promise<void>;
  subscribe: (listener: () => void) => () => void;
};

type ForecastLeaseOptions = {
  forecast: ForecastSource;
  configured: () => Promise<boolean>;
  holdMs?: number;
  waitMs?: number;
};

/**
 * The frame's forecast for a page that asks rather than follows: each ask keeps Home Assistant
 * followed for `holdMs` more, the first one waiting until Home Assistant has answered for the hours
 * and days, or `waitMs` at most. Null while
 * Home Assistant isn't set up, which follows nothing.
 */
export const createForecastLease = ({
  forecast,
  configured,
  holdMs = HOLD_MS,
  waitMs = WAIT_MS,
}: ForecastLeaseOptions) => {
  let release: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let warming = Promise.resolve();
  let giveUp = () => {};

  const stop = () => {
    clearTimeout(timer);
    release?.();
    release = undefined;
    giveUp();
  };

  const start = () => {
    release = forecast.subscribe(() => {});
    warming = new Promise<void>((resolve) => {
      const wait = setTimeout(resolve, waitMs);

      giveUp = () => {
        clearTimeout(wait);
        resolve();
      };

      void forecast.answered().then(giveUp);
    });
  };

  return {
    read: async (): Promise<FrameForecast | null> => {
      if (!(await configured())) {
        stop();

        return null;
      }

      if (!release) start();

      clearTimeout(timer);
      timer = setTimeout(stop, holdMs);
      await warming;

      return forecast.snapshot();
    },
    close: stop,
  };
};
