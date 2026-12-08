import {
  FRAME_IDLE_AFTER_DEFAULT,
  frameClockMinutes,
  isFrameNight,
} from '@visor/shared/frame/frame';
import type { FrameIdleAfter, FrameNight } from '@visor/shared/frame/frame';

export const isNight = (now: Date, night: FrameNight | undefined) =>
  night !== undefined && isFrameNight(now.getHours() * 60 + now.getMinutes(), night);

export const nightClock = (
  now: Date,
  night: FrameNight | undefined,
  awake: boolean | undefined,
  asked: boolean | undefined,
) => asked === true || (isNight(now, night) && awake !== true);

export const screenLevel = (
  brightness: { day?: number; night: number } | undefined,
  dark: boolean,
  preview: number | undefined,
) => preview ?? (dark ? brightness?.night : brightness?.day);

export const dimOpacity = (level: number | undefined) =>
  level === undefined ? 0 : Math.round((1 - level / 100) * 0.8 * 1000) / 1000;

const DAY = 86_400_000;

export const nightOffset = (now: Date) => {
  const day = Math.floor(
    (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(2020, 0, 1)) / DAY,
  );

  return { x: ((day * 37) % 49) - 24, y: ((day * 53) % 25) - 12 };
};

const RELOAD_HOUR = 3;

export const nextReload = (now: Date) => {
  const at = new Date(now);

  at.setHours(RELOAD_HOUR, 0, 0, 0);

  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);

  return at.getTime();
};

const HOUR = 3_600_000;

export const RELOAD_RETRY_MS = 5 * 60_000;

type Timers = {
  set: (run: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clear: (timer: ReturnType<typeof setTimeout>) => void;
};

const browserTimers: Timers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (timer) => clearTimeout(timer),
};

// Reloads daily at 3 AM to clear long-running browser leaks; rechecks hourly so sleep or clock jumps don't skip it.
export const scheduleDailyReload = (
  ready: () => Promise<boolean>,
  reload: () => void,
  now = () => Date.now(),
  timers: Timers = browserTimers,
) => {
  let target = nextReload(new Date(now()));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const check = async () => {
    const left = target - now();

    if (left > 0) {
      timer = timers.set(() => void check(), Math.min(left, HOUR));

      return;
    }

    if (await ready()) {
      if (!stopped) reload();

      return;
    }

    target = now() + RELOAD_RETRY_MS;

    if (!stopped) timer = timers.set(() => void check(), RELOAD_RETRY_MS);
  };

  void check();

  return () => {
    stopped = true;

    if (timer !== undefined) timers.clear(timer);
  };
};

const nextNightStart = (now: Date, night: FrameNight | undefined) => {
  if (!night || night.start === night.end) return undefined;

  const start = frameClockMinutes(night.start);

  const at = new Date(now);

  at.setHours(Math.floor(start / 60), start % 60, 0, 0);

  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);

  return at;
};

export const idleWait = (
  idleAfter: FrameIdleAfter | undefined,
  night: FrameNight | undefined,
  now: Date,
) => {
  const seconds = idleAfter ?? FRAME_IDLE_AFTER_DEFAULT;

  const awake = isNight(now, night) ? undefined : nextNightStart(now, night);
  const untilNight = awake ? awake.getTime() - now.getTime() : Number.POSITIVE_INFINITY;

  if (seconds > 0) return Math.min(seconds * 1000, untilNight);

  if (isNight(now, night)) return FRAME_IDLE_AFTER_DEFAULT * 1000;

  return Number.isFinite(untilNight) ? untilNight : undefined;
};
