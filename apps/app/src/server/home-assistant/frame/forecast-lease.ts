import type { FrameForecast } from '@visor/shared/frame';

/** How long the forecast stays followed after the last ask: a few of Home's polls. */
const HOLD_MS = 5 * 60_000;
/** How long the first ask waits for the hours and days once Home Assistant is followed. */
const WAIT_MS = 3000;

type ForecastSource = {
  snapshot: () => FrameForecast;
  subscribe: (listener: () => void) => () => void;
};

type ForecastLeaseOptions = {
  forecast: ForecastSource;
  configured: () => Promise<boolean>;
  holdMs?: number;
  waitMs?: number;
};

const filled = ({ hourly, daily }: FrameForecast) => hourly.length > 0 && daily.length > 0;

/**
 * The frame's forecast for a page that asks rather than follows: each ask keeps Home Assistant
 * followed for `holdMs` more, the first one waiting a moment for the hours and days. Null while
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
  let heard = () => {};

  const stop = () => {
    clearTimeout(timer);
    release?.();
    release = undefined;
    heard();
  };

  const start = () => {
    warming = new Promise<void>((resolve) => {
      const wait = setTimeout(() => heard(), waitMs);

      heard = () => {
        clearTimeout(wait);
        heard = () => {};
        resolve();
      };
    });

    const check = () => {
      if (filled(forecast.snapshot())) heard();
    };

    release = forecast.subscribe(check);
    // The frame may follow it already.
    check();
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
