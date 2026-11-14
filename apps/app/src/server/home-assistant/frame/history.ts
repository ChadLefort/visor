import { getLogger } from '@logtape/logtape';
import { FRAME_HISTORY, FRAME_LIMITS, type FrameHistory } from '@visor/shared/frame';
import {
  FRAME_SENSOR_RANGES,
  type FrameSensorDays,
  type FrameSensorHistory,
} from '@visor/shared/frame-devices';

import type { HomeAssistantLive, LiveChange, LiveEntity } from '../live';
import { domainOf } from '../registry';
import { record } from '../socket';
import { number } from './values';
import { createWatch } from './watch';

const logger = getLogger(['visor', 'home-assistant', 'history']);

const BUCKET_S = (FRAME_HISTORY.hours * 3600) / FRAME_HISTORY.points;

type Sample = [seconds: number, value: number];

type FrameHistoryOptions = {
  live: Pick<
    HomeAssistantLive,
    'command' | 'connected' | 'entities' | 'onChange' | 'retain' | 'temperatureUnit'
  >;
  /** The entities the frame's cards show, in any order; only numeric sensors and climate count. */
  entities: () => string[];
  now?: () => number;
  refreshMs?: number;
};

/** Numeric sensors and thermostats, the cards that draw a day's graph. */
const graphed = (id: string, entity: LiveEntity | undefined) => {
  const domain = domainOf(id);

  if (domain === 'climate') return true;

  return (
    domain === 'sensor' &&
    entity !== undefined &&
    (number(entity.state) !== undefined || entity.attributes.state_class !== undefined)
  );
};

/**
 * Means of `count` buckets `bucket` seconds long from `start`, oldest first. A quiet bucket carries
 * the value before it, since a sensor that didn't change still read the same; nothing is drawn
 * before the first reading.
 */
const bucketMeans = (samples: Sample[], start: number, bucket: number, count: number) => {
  const sums = new Array<number>(count).fill(0);
  const counts = new Array<number>(count).fill(0);

  for (const [seconds, value] of samples) {
    const index = Math.floor((seconds - start) / bucket);

    // The state the range started in counts toward the first bucket.
    const at = Math.min(Math.max(index, 0), count - 1);

    sums[at] = (sums[at] ?? 0) + value;
    counts[at] = (counts[at] ?? 0) + 1;
  }

  const points: Sample[] = [];
  let last: number | undefined;

  for (let index = 0; index < count; index++) {
    const taken = counts[index] ?? 0;

    if (taken) last = Math.round(((sums[index] ?? 0) / taken) * 100) / 100;

    if (last !== undefined) points.push([start + index * bucket, last]);
  }

  return points;
};

/** Half-hour means of the last day from `start`, oldest first. */
export const halfHourly = (samples: Sample[], start: number): Sample[] =>
  bucketMeans(samples, start, BUCKET_S, FRAME_HISTORY.points);

// Statistics times are milliseconds in current Home Assistant and ISO text in older ones.
const statisticSeconds = (value: unknown) => {
  if (typeof value === 'number') return value / 1000;

  const time = typeof value === 'string' ? Date.parse(value) : Number.NaN;

  return Number.isNaN(time) ? undefined : time / 1000;
};

const statisticSamples = (rows: unknown): Sample[] =>
  (Array.isArray(rows) ? rows : []).flatMap((row) => {
    const { start, mean } = record(row);
    const seconds = statisticSeconds(start);
    const value = number(mean);

    return seconds === undefined || value === undefined ? [] : [[seconds, value] as Sample];
  });

// History rows are compressed: `s` state, `a` attributes, `lu` and `lc` in seconds.
const historySamples = (rows: unknown, climate: boolean): Sample[] =>
  (Array.isArray(rows) ? rows : []).flatMap((row) => {
    const state = record(row);
    const seconds = number(state.lu) ?? number(state.lc);

    const value = climate ? number(record(state.a).current_temperature) : number(state.s);

    return seconds === undefined || value === undefined ? [] : [[seconds, value] as Sample];
  });

type Window = { start_time: string; end_time: string };

const readStatistics = async (
  live: FrameHistoryOptions['live'],
  ids: string[],
  window: Window,
  period = '5minute',
) => {
  if (!ids.length) return {};

  const result = await live
    .command({
      type: 'recorder/statistics_during_period',
      ...window,
      statistic_ids: ids,
      period,
      types: ['mean'],
    })
    .catch(() => /* A recorder without statistics falls back to plain history. */ ({}));

  return Object.fromEntries(ids.map((id) => [id, statisticSamples(record(result)[id])]));
};

const readHistory = async (
  live: FrameHistoryOptions['live'],
  ids: string[],
  window: Window,
  climate: boolean,
) => {
  if (!ids.length) return {};

  // A thermostat's reading is an attribute, so its rows keep their attributes.
  const result = record(
    await live.command({
      type: 'history/history_during_period',
      ...window,
      entity_ids: ids,
      minimal_response: !climate,
      no_attributes: !climate,
      significant_changes_only: false,
    }),
  );

  return Object.fromEntries(ids.map((id) => [id, historySamples(result[id], climate)]));
};

const unitOf = (live: FrameHistoryOptions['live'], id: string) => {
  if (domainOf(id) === 'climate') return live.temperatureUnit();

  const unit = live.entities().get(id)?.attributes.unit_of_measurement;

  return typeof unit === 'string' && unit ? unit.slice(0, 20) : undefined;
};

/** Each graphed entity's last day: statistics where the recorder keeps them, else its history. */
export const readFrameHistory = async (
  live: FrameHistoryOptions['live'],
  ids: string[],
  now: number,
): Promise<FrameHistory> => {
  const start = Math.floor(now / 1000) - FRAME_HISTORY.hours * 3600;

  const window = {
    start_time: new Date(start * 1000).toISOString(),
    end_time: new Date(now).toISOString(),
  };

  const sensors = ids.filter((id) => domainOf(id) === 'sensor');
  const climates = ids.filter((id) => domainOf(id) === 'climate');

  const [statistics, thermostats] = await Promise.all([
    readStatistics(live, sensors, window),
    readHistory(live, climates, window, true),
  ]);

  const missing = sensors.filter((id) => !statistics[id]?.length);
  const history = await readHistory(live, missing, window, false);
  const samples: Record<string, Sample[]> = { ...statistics, ...history, ...thermostats };

  return Object.fromEntries(
    ids.flatMap((id) => {
      const points = halfHourly(samples[id] ?? [], start);
      const unit = unitOf(live, id);

      return points.length ? [[id, { ...(unit ? { unit } : {}), points }]] : [];
    }),
  );
};

/**
 * One sensor's last 7 or 30 days for its view: hourly statistics where the recorder keeps them,
 * else its history, as `FRAME_SENSOR_RANGES` points.
 */
export const readSensorRange = async (
  live: FrameHistoryOptions['live'],
  id: string,
  days: FrameSensorDays,
  now: number,
): Promise<FrameSensorHistory> => {
  const { points: count } = FRAME_SENSOR_RANGES[days];
  const span = Number(days) * 86_400;
  const start = Math.floor(now / 1000) - span;

  const window = {
    start_time: new Date(start * 1000).toISOString(),
    end_time: new Date(now).toISOString(),
  };

  const statistics = (await readStatistics(live, [id], window, 'hour'))[id] ?? [];

  const samples = statistics.length
    ? statistics
    : ((await readHistory(live, [id], window, false))[id] ?? []);

  const unit = unitOf(live, id);

  return {
    ...(unit ? { unit } : {}),
    points: bucketMeans(samples, start, span / count, count),
  };
};

// Runs `task` one at a time while `ready`; asked again meanwhile, it runs once more after.
const oneAtATime = (task: () => Promise<void>, ready: () => boolean) => {
  let running = false;
  let again = false;

  const run = () => {
    if (!ready()) return;

    if (running) {
      again = true;

      return;
    }

    running = true;
    void task().finally(() => {
      running = false;

      if (again) {
        again = false;
        run();
      }
    });
  };

  return run;
};

/**
 * The last day of every numeric sensor and climate card, read from Home Assistant when a frame
 * starts following, every ten minutes, and when the cards change. Listeners hear only a change.
 */
export const createFrameHistory = ({
  live,
  entities,
  now = Date.now,
  refreshMs = FRAME_HISTORY.refreshMs,
}: FrameHistoryOptions) => {
  let value: FrameHistory = {};
  let json = '{}';
  let loadedFor: string | undefined;

  const tracked = () =>
    [...new Set(entities())]
      .filter((id) => graphed(id, live.entities().get(id)))
      .slice(0, FRAME_LIMITS.pinned);

  const load = async () => {
    const ids = tracked();

    // Set as the read starts, so changes heard meanwhile don't ask for the same entities again.
    loadedFor = ids.join('\n');

    const next = ids.length ? await readFrameHistory(live, ids, now()) : {};
    const nextJson = JSON.stringify(next);

    if (nextJson === json) return;

    value = next;
    json = nextJson;
    watch.notify();
  };

  const run = oneAtATime(
    () =>
      load().catch((error: unknown) => {
        // The next change or tick tries again.
        loadedFor = undefined;
        logger.warning('Sensor history could not be read: {error}', {
          error: error instanceof Error ? error.message : 'unknown',
        });
      }),
    () => watch.watched() && live.connected(),
  );

  const changed = ({ entities: ids, connected }: LiveChange) => {
    // Connecting, or a card's entity first reporting, may change what's graphed.
    if (connected && (ids.size === 0 || tracked().join('\n') !== loadedFor)) run();
  };

  const watch = createWatch({
    live,
    changed,
    also: () => {
      const timer = setInterval(run, refreshMs);

      return () => clearInterval(timer);
    },
  });

  return {
    snapshot: () => value,
    subscribe: (listener: () => void) => {
      const unsubscribe = watch.subscribe(listener);

      run();

      return unsubscribe;
    },
    /** The cards may have changed: reads again when they now graph other entities. */
    refresh: () => {
      if (tracked().join('\n') !== loadedFor) run();
    },
    close: watch.close,
  };
};

export type FrameHistoryService = ReturnType<typeof createFrameHistory>;
