import { getLogger } from '@logtape/logtape';
import type {
  FrameForecast,
  FrameForecastDay,
  FrameForecastHour,
  FrameWeatherNow,
} from '@visor/shared/frame';
import { record } from '@visor/shared/json-shape';

import { localDay, machineTimeZone } from '@/server/chats/day-chats';

import type { HomeAssistantLive, LiveChange, LiveEntity } from '../live';
import { type HomeSocket, text } from '../socket';
import { number } from './values';
import { createWatch } from './watch';

const logger = getLogger(['visor', 'home-assistant', 'forecast']);

const TYPES = ['hourly', 'daily'] as const;

type ForecastType = (typeof TYPES)[number];

type RawForecasts = Partial<Record<ForecastType, Record<string, unknown>[]>>;

const HOURS = 24;
const DAYS = 7;
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
/** How often a forecast Visor has to ask for is asked for again, beside each entity change. */
const ASK_MS = 30 * MINUTE_MS;
const SUN = 'sun.sun';
const WEATHER = 'weather.';
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

type FrameForecastOptions = {
  live: HomeAssistantLive;
  now?: () => number;
  /** The owner's zone, which decides where each forecast day falls. */
  timeZone?: () => string;
};

const timeOf = (value: unknown) => {
  const time = typeof value === 'string' ? Date.parse(value) : Number.NaN;

  return Number.isNaN(time) ? undefined : time;
};

const instantOf = (value: unknown) => {
  const time = timeOf(value);

  return time === undefined ? undefined : new Date(time).toISOString();
};

/** The first weather entity, as the weather line reads it. */
const weatherEntity = (live: Pick<HomeAssistantLive, 'entities'>) => {
  for (const id of live.entities().keys()) if (id.startsWith(WEATHER)) return id;

  return undefined;
};

/** The owner's date of a forecast's `datetime`; a bare date already is one. */
export const forecastDate = (datetime: unknown, timeZone: string) => {
  if (typeof datetime === 'string' && DATE_ONLY.test(datetime)) return datetime;

  const time = timeOf(datetime);

  return time === undefined ? undefined : localDay(time, timeZone);
};

/** From the hour now falls in, in order, at most a day of them. */
export const mapHours = (raw: Record<string, unknown>[] = [], now: number): FrameForecastHour[] => {
  const hours = new Map<number, FrameForecastHour>();

  for (const entry of raw) {
    const at = timeOf(entry.datetime);
    const temperature = number(entry.temperature);
    const condition = text(entry.condition);

    if (at === undefined || temperature === undefined || !condition) continue;

    if (at + HOUR_MS <= now || hours.has(at)) continue;

    hours.set(at, {
      at: new Date(at).toISOString(),
      temperature,
      condition,
      precipitation: number(entry.precipitation_probability),
      windSpeed: number(entry.wind_speed),
    });
  }

  return [...hours]
    .sort(([a], [b]) => a - b)
    .slice(0, HOURS)
    .map(([, hour]) => hour);
};

/** From the owner's today, in order, a week of them. */
export const mapDays = (
  raw: Record<string, unknown>[] = [],
  now: number,
  timeZone: string,
): FrameForecastDay[] => {
  const today = localDay(now, timeZone);
  const days = new Map<string, FrameForecastDay>();

  for (const entry of raw) {
    const date = forecastDate(entry.datetime, timeZone);
    const high = number(entry.temperature);
    const condition = text(entry.condition);

    if (!date || date < today || high === undefined || !condition || days.has(date)) continue;

    days.set(date, {
      date,
      high,
      low: number(entry.templow),
      condition,
      precipitation: number(entry.precipitation_probability),
    });
  }

  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(0, DAYS);
};

const mapNow = (
  entity: LiveEntity | undefined,
  homeUnit: string | undefined,
  today: FrameForecastDay | undefined,
): FrameWeatherNow | undefined => {
  const attributes = entity?.attributes ?? {};
  const temperature = number(attributes.temperature);
  const unit = text(attributes.temperature_unit) ?? homeUnit;

  if (!entity || temperature === undefined || !unit) return undefined;

  return {
    temperature,
    unit,
    condition: entity.state,
    high: today?.high,
    low: today?.low,
    apparent: number(attributes.apparent_temperature),
    humidity: number(attributes.humidity),
    windSpeed: number(attributes.wind_speed),
    windBearing: number(attributes.wind_bearing),
    windUnit: text(attributes.wind_speed_unit),
    uv: number(attributes.uv_index),
    dewPoint: number(attributes.dew_point),
    pressure: number(attributes.pressure),
    pressureUnit: text(attributes.pressure_unit),
    visibility: number(attributes.visibility),
    visibilityUnit: text(attributes.visibility_unit),
    cloudCoverage: number(attributes.cloud_coverage),
  };
};

const readForecast = (
  live: HomeAssistantLive,
  raw: RawForecasts,
  now: number,
  timeZone: string,
): FrameForecast => {
  const id = weatherEntity(live);
  const sun = live.entities().get(SUN)?.attributes ?? {};
  const daily = id ? mapDays(raw.daily, now, timeZone) : [];
  const today = daily[0]?.date === localDay(now, timeZone) ? daily[0] : undefined;

  return {
    now: mapNow(id ? live.entities().get(id) : undefined, live.temperatureUnit(), today),
    hourly: id ? mapHours(raw.hourly, now) : [],
    daily,
    sunrise: instantOf(sun.next_rising),
    sunset: instantOf(sun.next_setting),
  };
};

const forecastOf = (value: unknown) => {
  const forecast = record(value).forecast;

  return Array.isArray(forecast) ? forecast.map(record) : [];
};

type Followed = {
  id: string;
  type: ForecastType;
  set: (list: Record<string, unknown>[]) => void;
  /** Home Assistant had no forecast of this type to give. */
  missed: () => void;
};

// Asks the `weather.get_forecasts` service, again whenever the entity changes and every half hour,
// for a Home Assistant or an entity that can't be followed.
const askForecast = (live: HomeAssistantLive, socket: HomeSocket, forecast: Followed) => {
  let asking = false;

  const ask = () => {
    if (asking) return;

    asking = true;
    socket
      .command({
        type: 'call_service',
        domain: 'weather',
        service: 'get_forecasts',
        service_data: { type: forecast.type },
        target: { entity_id: forecast.id },
        return_response: true,
      })
      .then((result) => forecast.set(forecastOf(record(record(result).response)[forecast.id])))
      .catch((error: unknown) => {
        logger.debug('Home Assistant has no {type} forecast: {error}', {
          type: forecast.type,
          error,
        });
        forecast.missed();
      })
      .finally(() => {
        asking = false;
      });
  };

  const detach = live.onChange(({ entities }) => {
    if (entities.has(forecast.id)) ask();
  });

  const timer = setInterval(ask, ASK_MS);

  ask();

  return () => {
    detach();
    clearInterval(timer);
  };
};

// Follows one forecast type, or asks for it when following isn't supported or fails.
const followForecast = async (live: HomeAssistantLive, socket: HomeSocket, forecast: Followed) => {
  try {
    return await socket.subscribe(
      { type: 'weather/subscribe_forecast', entity_id: forecast.id, forecast_type: forecast.type },
      (event) => forecast.set(forecastOf(event)),
    );
  } catch {
    return askForecast(live, socket, forecast);
  }
};

// The first weather entity's forecasts as Home Assistant last gave them, followed on each
// connection while `follow` holds them and started over when another entity becomes first.
const createForecastFeed = (live: HomeAssistantLive, heard: () => void) => {
  // The forecasts last heard, and whose they are, kept while no one follows them.
  let raw: RawForecasts = {};
  let rawFor: string | undefined;
  let followed: string | undefined;
  let detach = () => {};
  // The types Home Assistant has answered for, with a forecast or without one, and who waits on both.
  const answered = new Set<ForecastType>();
  const waiting = new Set<() => void>();

  const settle = () => {
    for (const resolve of waiting) resolve();

    waiting.clear();
  };

  const answer = (type: ForecastType) => {
    answered.add(type);

    if (answered.size === TYPES.length) settle();
  };

  const unfollow = () => {
    detach();
    detach = () => {};
    followed = undefined;
  };

  const session = (id: string) => async (socket: HomeSocket) => {
    const stops = await Promise.all(
      TYPES.map((type) =>
        followForecast(live, socket, {
          id,
          type,
          set: (list) => {
            raw = { ...raw, [type]: list };
            answer(type);
            heard();
          },
          missed: () => answer(type),
        }),
      ),
    );

    return () => {
      for (const stopOne of stops) stopOne();
    };
  };

  return {
    raw: () => raw,
    /** Once Home Assistant has answered for the hours and the days, whether it had them or not. */
    answered: () =>
      answered.size === TYPES.length
        ? Promise.resolve()
        : new Promise<void>((resolve) => waiting.add(resolve)),
    /** Follows the first weather entity, if it isn't already. */
    follow: () => {
      const id = weatherEntity(live);

      if (id === followed) return;

      unfollow();
      followed = id;

      if (!id) return;

      if (id !== rawFor) {
        raw = {};
        rawFor = id;
        answered.clear();
      }

      detach = live.attach(session(id));
    },
    stop: () => {
      unfollow();
      // No one follows it now, so no answer is coming.
      settle();
    },
  };
};

/**
 * The home's weather for the frame's Weather tab: the first weather entity's conditions, its hourly
 * and daily forecasts and the next sunrise and sunset. Home Assistant is followed only while
 * something subscribes, and listeners hear only a change to what the frame would be sent.
 */
export const createFrameForecast = ({
  live,
  now = Date.now,
  timeZone = machineTimeZone,
}: FrameForecastOptions) => {
  const snapshot = () => readForecast(live, feed.raw(), now(), timeZone());

  const changed = ({ entities }: LiveChange) => {
    const ids = [...entities];

    if (ids.some((id) => id.startsWith(WEATHER))) feed.follow();

    if (ids.some((id) => id === SUN || id.startsWith(WEATHER))) watch.announce();
  };

  const watch = createWatch({
    live,
    changed,
    read: snapshot,
    also: () => {
      // Hours and days pass without Home Assistant saying anything.
      const timer = setInterval(watch.announce, MINUTE_MS);

      feed.follow();

      return () => {
        clearInterval(timer);
        feed.stop();
      };
    },
  });

  const feed = createForecastFeed(live, watch.announce);

  return {
    snapshot,
    answered: feed.answered,
    /** Keeps Home Assistant followed while subscribed; listeners hear only a changed forecast. */
    subscribe: watch.subscribe,
    close: watch.close,
  };
};
