const minutesOf = (time: string) => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time);

  if (!match) return undefined;

  const minutes = Number(match[1]) * 60 + Number(match[2]);

  return minutes < 24 * 60 ? minutes : undefined;
};

/** Whether `now` falls in the night hours, `HH:MM` to `HH:MM` local, which may cross midnight. */
export const isNight = (now: Date, night: { start: string; end: string } | undefined) => {
  const start = night && minutesOf(night.start);
  const end = night && minutesOf(night.end);

  if (start === undefined || end === undefined || start === end) return false;

  const at = now.getHours() * 60 + now.getMinutes();

  return start < end ? at >= start && at < end : at >= start || at < end;
};

/**
 * Whether the idle screen shows the night clock: asked for now from the quick controls, or in the
 * night hours unless Stay awake runs until after `now`.
 */
export const nightClock = (
  now: Date,
  night: { start: string; end: string } | undefined,
  awake: number | undefined,
  asked: boolean | undefined,
) => asked === true || (isNight(now, night) && !(awake !== undefined && awake > now.getTime()));

/**
 * The screen's level as a share of full, 1 to 100, or undefined to leave it as it is: a level being
 * dragged first, then the night clock's, else the day's, which is left out to keep the system's.
 */
export const screenLevel = (
  brightness: { day?: number; night: number } | undefined,
  dark: boolean,
  preview: number | undefined,
) => preview ?? (dark ? brightness?.night : brightness?.day);

/**
 * How dark the black over the web frame is for a level: it can't set the backlight, so a black
 * overlay at most 80% opaque stands in for it.
 */
export const dimOpacity = (level: number | undefined) =>
  level === undefined ? 0 : Math.round((1 - level / 100) * 0.8 * 1000) / 1000;

const DAY = 86_400_000;

/**
 * Where the night clock sits today, in CSS pixels off centre: a small step each day, so the dim
 * clock doesn't burn into one place over weeks.
 */
export const nightOffset = (now: Date) => {
  const day = Math.floor(
    (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(2020, 0, 1)) / DAY,
  );

  return { x: ((day * 37) % 49) - 24, y: ((day * 53) % 25) - 12 };
};

const RELOAD_HOUR = 3;

/** The next 3 AM, local, after `now`. */
export const nextReload = (now: Date) => {
  const at = new Date(now);

  at.setHours(RELOAD_HOUR, 0, 0, 0);

  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);

  return at.getTime();
};

const HOUR = 3_600_000;

/** How long to wait before trying the reload again when Visor isn't serving the page. */
export const RELOAD_RETRY_MS = 5 * 60_000;

/**
 * Reloads the page once a day at 3 AM, which clears what weeks of running leak, but only once
 * `ready` finds Visor serving the page; until then it tries again every five minutes. It looks at
 * the wall clock at least hourly, so a frame that slept or had its clock set still reloads.
 */
type Timers = {
  set: (run: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clear: (timer: ReturnType<typeof setTimeout>) => void;
};

const browserTimers: Timers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (timer) => clearTimeout(timer),
};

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

/** How long the dashboard waits untouched by default before going back to the photos. */
export const IDLE_AFTER_DEFAULT = 60;

const IDLE_AFTER_CHOICES = new Set([0, 30, 60, 120, 300, 600]);

/** The local time the night next starts after `now`, or undefined without night hours. */
const nextNightStart = (now: Date, night: { start: string; end: string } | undefined) => {
  const start = night && minutesOf(night.start);
  const end = night && minutesOf(night.end);

  if (start === undefined || end === undefined || start === end) return undefined;

  const at = new Date(now);

  at.setHours(Math.floor(start / 60), start % 60, 0, 0);

  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);

  return at;
};

/**
 * How long the dashboard waits untouched before going back to the photos, in ms: the owner's
 * `idleAfter` seconds, or a minute when it's missing or not one of the choices, and never past the
 * start of the night hours, which still win. Never (0) waits for the night; woken at night, it
 * waits the default minute. Undefined when nothing ends it: Never, with no night hours.
 */
export const idleWait = (
  idleAfter: number | undefined,
  night: { start: string; end: string } | undefined,
  now: Date,
) => {
  const seconds =
    idleAfter !== undefined && IDLE_AFTER_CHOICES.has(idleAfter) ? idleAfter : IDLE_AFTER_DEFAULT;

  const awake = isNight(now, night) ? undefined : nextNightStart(now, night);
  const untilNight = awake ? awake.getTime() - now.getTime() : Number.POSITIVE_INFINITY;

  if (seconds > 0) return Math.min(seconds * 1000, untilNight);

  if (isNight(now, night)) return IDLE_AFTER_DEFAULT * 1000;

  return Number.isFinite(untilNight) ? untilNight : undefined;
};
