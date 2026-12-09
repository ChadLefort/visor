import type { FrameForecast } from '@visor/shared/frame/frame';

const HOLD_MS = 5 * 60_000;
const WAIT_MS = 3000;

type ForecastSource = {
  snapshot: () => FrameForecast;
  answered: () => Promise<void>;
  subscribe: (listener: () => void) => () => void;
};

type ForecastLeaseOptions = {
  forecast: ForecastSource;
  configured: () => Promise<boolean>;
  holdMs?: number;
};

export const createForecastLease = ({
  forecast,
  configured,
  holdMs = HOLD_MS,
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
      const wait = setTimeout(resolve, WAIT_MS);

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
