import { getLogger } from '@logtape/logtape';
import { FRAME_SENSOR_RANGES } from '@visor/frame-shared/wire/devices';
import type { FrameSensorDays, FrameSensorHistory } from '@visor/frame-shared/wire/devices';
import { FRAME_HISTORY, FRAME_LIMITS } from '@visor/frame-shared/wire/frame';
import type { FrameHistory } from '@visor/frame-shared/wire/frame';
import * as z from 'zod/mini';

import type { HomeAssistantLive, LiveChange, LiveEntity } from '../live';
import { domainOf } from '../registry';
import { number } from './values';
import { createWatch } from './watch';

const logger = getLogger(['visor', 'home-assistant', 'history']);

const BUCKET_S = (FRAME_HISTORY.hours * 3600) / FRAME_HISTORY.points;

type Sample = [seconds: number, value: number];

const OptionalSchema = z.optional(z.unknown());

const StatisticsSchema = z.catch(
  z.record(
    z.string(),
    z.catch(z.array(z.catch(z.object({ start: OptionalSchema, mean: OptionalSchema }), {})), []),
  ),
  {},
);

export const HistorySchema = z.catch(
  z.record(
    z.string(),
    z.catch(
      z.array(
        z.catch(
          z.object({
            s: OptionalSchema,
            a: z.catch(z.object({ current_temperature: OptionalSchema }), {}),
            lu: OptionalSchema,
            lc: OptionalSchema,
          }),
          { a: {} },
        ),
      ),
      [],
    ),
  ),
  {},
);

type StatisticRows = z.output<typeof StatisticsSchema>[string];

type HistoryRows = z.output<typeof HistorySchema>[string];

type FrameHistoryOptions = {
  live: Pick<
    HomeAssistantLive,
    'command' | 'connected' | 'entities' | 'onChange' | 'retain' | 'temperatureUnit'
  >;
  entities: () => string[];
  now?: () => number;
  refreshMs?: number;
};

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

const halfHourly = (samples: Sample[], start: number): Sample[] =>
  bucketMeans(samples, start, BUCKET_S, FRAME_HISTORY.points);

// Statistics times are milliseconds in current Home Assistant and ISO text in older ones.
const statisticSeconds = (value: unknown) => {
  if (typeof value === 'number') return value / 1000;

  const time = typeof value === 'string' ? Date.parse(value) : Number.NaN;

  return Number.isNaN(time) ? undefined : time / 1000;
};

const statisticSamples = (rows: StatisticRows): Sample[] =>
  rows.flatMap(({ start, mean }) => {
    const seconds = statisticSeconds(start);
    const value = number(mean);

    return seconds === undefined || value === undefined ? [] : [[seconds, value] as Sample];
  });

// History rows are compressed: `s` state, `a` attributes, `lu` and `lc` in seconds.
const historySamples = (rows: HistoryRows, climate: boolean): Sample[] =>
  rows.flatMap((state) => {
    const seconds = number(state.lu) ?? number(state.lc);

    const value = climate ? number(state.a.current_temperature) : number(state.s);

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

  const statistics = z.parse(StatisticsSchema, result);

  return Object.fromEntries(ids.map((id) => [id, statisticSamples(statistics[id] ?? [])]));
};

const readHistory = async (
  live: FrameHistoryOptions['live'],
  ids: string[],
  window: Window,
  climate: boolean,
) => {
  if (!ids.length) return {};

  // A thermostat's reading is an attribute, so its rows keep their attributes.
  const result = z.parse(
    HistorySchema,
    await live.command({
      type: 'history/history_during_period',
      ...window,
      entity_ids: ids,
      minimal_response: !climate,
      no_attributes: !climate,
      significant_changes_only: false,
    }),
  );

  return Object.fromEntries(ids.map((id) => [id, historySamples(result[id] ?? [], climate)]));
};

const unitOf = (live: FrameHistoryOptions['live'], id: string) => {
  if (domainOf(id) === 'climate') return live.temperatureUnit();

  const unit = live.entities().get(id)?.attributes.unit_of_measurement;

  return typeof unit === 'string' && unit ? unit.slice(0, 20) : undefined;
};

const readFrameHistory = async (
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
    refresh: () => {
      if (tracked().join('\n') !== loadedFor) run();
    },
    close: watch.close,
  };
};
