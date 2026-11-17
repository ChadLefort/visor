import type { FrameVacuumPart, FrameVacuumUpkeep } from '@visor/shared/frame-vacuum';
import { record } from '@visor/shared/json-shape';

import type { HomeAssistantLive, LiveEntity } from '../live';
import { deviceEntities, domainOf } from '../registry';
import { text } from '../socket';
import { entityName, shortName } from './entity';
import { number } from './values';

/** What a vacuum's upkeep reads from Home Assistant. */
export type UpkeepHome = Pick<HomeAssistantLive, 'entities' | 'registry'>;

type Found = { id: string; key: string; entity: LiveEntity };

const LIMITS = { parts: 12, dock: 8, errors: 4, cleans: 10 };

/** How long a part lasts in hours, as Roborock counts it, to turn hours left into how much is left. */
const LIVES: Record<string, number> = {
  main_brush: 300,
  side_brush: 200,
  filter: 150,
  sensor: 30,
};

const DOMAINS = ['sensor', 'binary_sensor', 'switch', 'number', 'time'];

/**
 * The enabled, shown entities on the vacuum's device that upkeep reads, each with the key it's
 * known by: Home Assistant's translation key, else its entity id's name.
 */
const upkeepEntities = (vacuumId: string, home: UpkeepHome): Found[] =>
  deviceEntities(home.registry(), vacuumId, DOMAINS).flatMap(({ id, translationKey }) => {
    const entity = home.entities().get(id);

    return entity ? [{ id, key: translationKey ?? id.slice(id.indexOf('.') + 1), entity }] : [];
  });

const label = (found: Found, home: UpkeepHome) => {
  const name = entityName(found.id, found.entity.attributes);

  return (shortName(found.id, name, home.registry()) ?? name).slice(0, 120);
};

const unitOf = (entity: LiveEntity) => text(entity.attributes.unit_of_measurement);

/** A duration in hours, from Home Assistant's own unit for it. */
const hoursOf = (value: number, unit: string | undefined) => {
  switch (unit) {
    case 'min':
      return value / 60;
    case 's':
      return value / 3600;
    case 'd':
      return value * 24;
    case 'h':
      return value;
    default:
      return undefined;
  }
};

const round = (value: number, places = 0) => Math.round(value * 10 ** places) / 10 ** places;

const CONSUMABLE = /(?:time_left|_left|lifespan|life_left|remaining)/;
const PART = /brush|filter|sensor|mop|pad|strainer|bag/;

const kindOf = (key: string): FrameVacuumPart['kind'] => {
  if (key.includes('brush')) return 'brush';

  if (key.includes('filter') || key.includes('strainer')) return 'filter';

  if (key.includes('sensor')) return 'sensor';

  return key.includes('mop') || key.includes('pad') ? 'mop' : 'other';
};

const lifeOf = (key: string) =>
  Object.entries(LIVES).find(([part]) => key.startsWith(part) || key.includes(`_${part}`))?.[1];

// A consumable sensor: how long a brush, filter or the sensors have left, in time or percent.
const part = (found: Found, home: UpkeepHome): FrameVacuumPart[] => {
  const { id, key, entity } = found;
  const value = number(entity.state);

  if (domainOf(id) !== 'sensor' || !CONSUMABLE.test(key) || !PART.test(key) || value === undefined)
    return [];

  const unit = unitOf(entity);
  // "Main brush time left" says "Main brush": the bar and the hours beside it say the rest.
  const name = label(found, home);

  const base = {
    id,
    name: name.replace(/\s+(?:time\s+)?(?:left|remaining)$/i, '') || name,
    kind: kindOf(key),
  };

  if (unit === '%') return [{ ...base, percent: Math.min(100, Math.max(0, round(value))) }];

  const hours = hoursOf(value, unit);

  if (hours === undefined) return [];

  const life = lifeOf(key);
  const left = Math.max(0, round(hours, 1));

  return [
    {
      ...base,
      hours: left,
      ...(life ? { percent: Math.min(100, round((left / life) * 100)) } : {}),
    },
  ];
};

const NOT_DOCK = /charging|cleaning|running/;
const PROBLEM = /shortage|full|error|dirty|low|blocked|stuck/;

// A binary sensor on the vacuum: its water tank or mop attached, or a dock problem like no water.
const fact = (found: Found, home: UpkeepHome) => {
  const { id, key, entity } = found;
  const deviceClass = text(entity.attributes.device_class);

  if (domainOf(id) !== 'binary_sensor' || NOT_DOCK.test(key) || deviceClass === 'battery_charging')
    return [];

  if (entity.state !== 'on' && entity.state !== 'off') return [];

  return [
    {
      id,
      name: label(found, home),
      on: entity.state === 'on',
      problem: deviceClass === 'problem' || PROBLEM.test(key),
    },
  ];
};

const FINE = new Set(['none', 'ok', 'no_error', 'normal', 'unknown', 'unavailable', '0', '']);

const humanize = (state: string) => {
  const words = state.replaceAll('_', ' ').trim();

  return words.charAt(0).toUpperCase() + words.slice(1);
};

const isError = ({ id, key }: Found) => domainOf(id) === 'sensor' && /(?:^|_)error$/.test(key);

/** Its error sensors' errors now, in their words: empty when none, unset when it has no such sensor. */
const errorsOf = (found: Found[], home: UpkeepHome) => {
  const sensors = found.filter(isError);

  if (!sensors.length) return undefined;

  return sensors
    .filter(({ entity }) => !FINE.has(entity.state.toLowerCase()))
    .map((each) => `${label(each, home)}: ${humanize(each.entity.state)}`.slice(0, 120))
    .slice(0, LIMITS.errors);
};

const DND = /do_not_disturb|dnd/;

const clockOf = (state: string) => /^(\d{2}:\d{2})/.exec(state)?.[1];

/** Do Not Disturb, from its switch and, when it has them, its start and end times. */
export const vacuumQuiet = (vacuumId: string, home: UpkeepHome) => {
  const found = upkeepEntities(vacuumId, home);
  const toggle = found.find(({ id, key }) => domainOf(id) === 'switch' && DND.test(key));

  if (!toggle || (toggle.entity.state !== 'on' && toggle.entity.state !== 'off')) return undefined;

  const time = (end: RegExp) =>
    found
      .filter(({ id, key }) => domainOf(id) === 'time' && DND.test(key) && end.test(key))
      .map(({ entity }) => clockOf(entity.state))
      .find(Boolean);

  const from = time(/begin|start/);
  const to = time(/end|stop/);

  return {
    id: toggle.id,
    on: toggle.entity.state === 'on',
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };
};

/** Its voice's volume, from its volume number. */
export const vacuumVolume = (vacuumId: string, home: UpkeepHome) => {
  const found = upkeepEntities(vacuumId, home).find(
    ({ id, key }) => domainOf(id) === 'number' && key.includes('volume'),
  );

  const value = found && number(found.entity.state);

  if (!found || value === undefined) return undefined;

  const { min, max, step } = found.entity.attributes;

  return {
    id: found.id,
    value,
    min: number(min) ?? 0,
    max: number(max) ?? 100,
    step: number(step) ?? 1,
  };
};

const totalsOf = (found: Found[]) => {
  const total = (pattern: RegExp) =>
    found.find(({ id, key }) => domainOf(id) === 'sensor' && pattern.test(key));

  const count = total(/^(?:total_)?clean(?:ing)?_count$|total_cleaning_count/);
  const time = total(/total_clean(?:ing)?_time/);
  const area = total(/total_clean(?:ing)?_area/);
  const cleans = count && number(count.entity.state);
  const spent = time && number(time.entity.state);
  const hours = spent === undefined || !time ? undefined : hoursOf(spent, unitOf(time.entity));
  const covered = area && number(area.entity.state);
  const areaUnit = area && unitOf(area.entity);

  const totals = {
    ...(cleans === undefined ? {} : { cleans: Math.round(cleans) }),
    ...(hours === undefined ? {} : { hours: Math.round(hours) }),
    ...(covered === undefined ? {} : { area: Math.round(covered) }),
    ...(covered !== undefined && areaUnit ? { areaUnit: areaUnit.slice(0, 20) } : {}),
  };

  return Object.keys(totals).length ? totals : undefined;
};

type Sample = { state: string; at: number };

// The working states one clean runs through; any other ends it.
const RUN = new Set(['cleaning', 'paused', 'returning']);

/**
 * The cleans in a vacuum's state history, newest first: each run of cleaning, pausing and heading
 * home that started cleaning, timed by its minutes in `cleaning`. One still going counts to now.
 */
export const cleansOf = (samples: readonly Sample[], now: number) => {
  const cleans: { at: number; ms: number }[] = [];
  let current: { at: number; ms: number } | undefined;

  samples.forEach((sample, index) => {
    const end = samples[index + 1]?.at ?? now;

    if (!RUN.has(sample.state)) {
      current = undefined;

      return;
    }

    if (sample.state === 'cleaning') {
      if (!current) {
        current = { at: sample.at, ms: 0 };
        cleans.push(current);
      }

      current.ms += Math.max(0, end - sample.at);
    }
  });

  return cleans
    .reverse()
    .slice(0, LIMITS.cleans)
    .map(({ at, ms }) => ({ at: new Date(at).toISOString(), minutes: Math.round(ms / 60_000) }));
};

const WEEK_MS = 7 * 24 * 60 * 60_000;

// History rows are compressed: `s` state, `lu` and `lc` in seconds.
const readCleans = async (
  live: Pick<HomeAssistantLive, 'command'>,
  vacuumId: string,
  now: number,
) => {
  const result = record(
    await live.command({
      type: 'history/history_during_period',
      start_time: new Date(now - WEEK_MS).toISOString(),
      end_time: new Date(now).toISOString(),
      entity_ids: [vacuumId],
      minimal_response: true,
      no_attributes: true,
      significant_changes_only: false,
    }),
  );

  const rows = result[vacuumId];

  const samples = (Array.isArray(rows) ? rows : []).flatMap((row): Sample[] => {
    const { s, lu, lc } = record(row);
    const seconds = number(lu) ?? number(lc);

    return typeof s === 'string' && seconds !== undefined ? [{ state: s, at: seconds * 1000 }] : [];
  });

  return cleansOf(samples, now);
};

/**
 * A vacuum's upkeep, each part only when its device reports it: its parts from its consumable
 * sensors, what's fitted and the dock's problems, its errors, Do Not Disturb, its voice, its
 * totals, and its last week's cleans from Home Assistant's history, left out when that fails.
 */
export const readVacuumUpkeep = async (
  vacuumId: string,
  live: Pick<HomeAssistantLive, 'entities' | 'registry' | 'command'>,
  now: number,
): Promise<FrameVacuumUpkeep> => {
  const found = upkeepEntities(vacuumId, live);
  const cleans = await readCleans(live, vacuumId, now).catch(() => undefined);

  const fields = {
    parts: found.flatMap((each) => part(each, live)).slice(0, LIMITS.parts),
    dock: found.flatMap((each) => fact(each, live)).slice(0, LIMITS.dock),
    errors: errorsOf(found, live),
    quiet: vacuumQuiet(vacuumId, live),
    volume: vacuumVolume(vacuumId, live),
    totals: totalsOf(found),
    cleans,
  };

  // Unset fields are left out, and so are empty lists, but for errors, where empty means none.
  return Object.fromEntries(
    Object.entries(fields).filter(
      ([field, value]) =>
        value !== undefined && !(Array.isArray(value) && !value.length && field !== 'errors'),
    ),
  );
};
