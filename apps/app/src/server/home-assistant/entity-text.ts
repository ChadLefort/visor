import type { EntityState, HomeInfo } from './client';

/** How the home tells time and temperature, from its own config. */
export type HomeUnits = { format: Intl.DateTimeFormat; temperature?: string };

// Home Assistant sends every time in UTC.
const ISO_TIME = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})/g;

const number = (value: unknown) => (typeof value === 'number' ? value : undefined);

const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

// Without a zone from Home Assistant, the clock is this machine's, which sits in the same home.
export const homeUnits = ({ time_zone, language, unit_system }: HomeInfo): HomeUnits => ({
  format: new Intl.DateTimeFormat(language ?? 'en', {
    timeZone: time_zone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }),
  temperature: unit_system?.temperature,
});

/** Every UTC time in `value`, as the home's clock shows it. */
export const localTimes = (value: string, units: HomeUnits) =>
  value.replaceAll(ISO_TIME, (time) => units.format.format(new Date(time)));

const degrees = (value: number | undefined, unit?: string) =>
  value === undefined ? undefined : `${value}${unit ? ` ${unit}` : ''}`;

const climate = (attributes: EntityState['attributes'], unit?: string) => {
  const now = degrees(number(attributes.current_temperature), unit);
  const low = number(attributes.target_temp_low);
  const high = number(attributes.target_temp_high);

  const range =
    low !== undefined && high !== undefined ? `${low} to ${degrees(high, unit)}` : undefined;

  const target = degrees(number(attributes.temperature), unit) ?? range;

  return [now && `${now} now`, target && `set to ${target}`];
};

const reading = ({ entity_id, state, attributes }: EntityState, units: HomeUnits) => {
  if (attributes.device_class === 'timestamp') return localTimes(state, units);

  const unit = text(attributes.unit_of_measurement);

  if (unit) return `${state} ${unit}`;

  if (entity_id.startsWith('climate.'))
    return [state, ...climate(attributes, units.temperature)].filter(Boolean).join(', ');

  if (entity_id.startsWith('weather.')) {
    const temperature = degrees(
      number(attributes.temperature),
      text(attributes.temperature_unit) ?? units.temperature,
    );

    return temperature ? `${state}, ${temperature}` : state;
  }

  return state;
};

const friendlyName = (entity: EntityState) => text(entity.attributes.friendly_name);

/** An entity as the owner would say it, with its id set apart for calls. */
export const entityLine = (entity: EntityState, units: HomeUnits) =>
  `${friendlyName(entity) ?? entity.entity_id}: ${reading(entity, units)} [${entity.entity_id}]`;

/** An entity after a change, with no id, since the call already named it. */
export const changedLine = (entity: EntityState, units: HomeUnits) =>
  `${friendlyName(entity) ?? entity.entity_id}: ${reading(entity, units)}`;
