import type { FrameEntity } from './frame';
import { readingText } from './frame-format';

const NAMES: Record<string, string> = { heat_cool: 'Heat and cool' };

export const humanize = (name: string) => {
  const known = NAMES[name];

  if (known) return known;

  const words = name
    .replaceAll(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replaceAll(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[_\- ]/)
    .filter(Boolean);

  if (!words.length) return name;

  return words
    .map((word, index) => {
      const shown = word.length > 1 && /^[A-Z0-9]+$/.test(word) ? word : word.toLowerCase();

      return index === 0 ? shown.charAt(0).toUpperCase() + shown.slice(1) : shown;
    })
    .join(' ');
};

type ClimateIcon = 'power' | 'flame' | 'snowflake' | 'fan' | 'droplet' | 'thermometer';

const MODE_ICONS: Partial<Record<string, ClimateIcon>> = {
  cool: 'snowflake',
  heat: 'flame',
  fan_only: 'fan',
  dry: 'droplet',
};

export const halfDegrees = (value: number) => `${Math.round(value * 2) / 2}°`;

type FrameClimateStatus = {
  icon: ClimateIcon;
  tone: 'heat' | 'cool' | 'quiet';
  text: string;
};

type Climate = Pick<FrameEntity, 'state' | 'hvacAction' | 'target'>;

export const climateStatus = ({ state, hvacAction, target }: Climate): FrameClimateStatus => {
  const degrees = target === undefined ? undefined : halfDegrees(target);

  if (state === 'off' || hvacAction === 'off') return { icon: 'power', tone: 'quiet', text: 'Off' };

  if (hvacAction === 'heating' || hvacAction === 'preheating') {
    return { icon: 'flame', tone: 'heat', text: degrees ? `Heating to ${degrees}` : 'Heating' };
  }

  if (hvacAction === 'cooling') {
    return { icon: 'snowflake', tone: 'cool', text: degrees ? `Cooling to ${degrees}` : 'Cooling' };
  }

  const at = degrees ? ` at ${degrees}` : '';
  const mode = humanize(state);

  return {
    icon: MODE_ICONS[state] ?? 'thermometer',
    tone: 'quiet',
    text: hvacAction === undefined ? `${mode}${at}` : `Idle, ${mode.toLowerCase()}${at}`,
  };
};

type Stated = Pick<FrameEntity, 'state'> & {
  kind: string;
  unit?: string | undefined;
  brightness?: number | undefined;
  mediaTitle?: string | undefined;
};

export const stateWords = ({ kind, state, unit, brightness, mediaTitle }: Stated) => {
  if (state === 'unavailable' || state === 'unknown') return 'Unavailable';

  const on = state === 'on';

  switch (kind) {
    case 'light':
      if (!on) return 'Off';

      return brightness === undefined ? 'On' : `On, ${Math.round(brightness)}%`;
    case 'switch':
      return on ? 'On' : 'Off';
    case 'binary_sensor':
      return on ? 'Open' : 'Closed';
    case 'media':
      return [humanize(state), mediaTitle].filter(Boolean).join(', ');
    case 'person':
      return state === 'home' ? 'Home' : state === 'not_home' ? 'Away' : state;
    default:
      return unit ? readingText(state, unit) : humanize(state);
  }
};

export const FRAME_HUMANIZE_CASES: readonly (readonly [name: string, shows: string])[] = [
  ['heat_cool', 'Heat and cool'],
  ['fan_only', 'Fan only'],
  ['NoHold', 'No hold'],
  ['PermanentHold', 'Permanent hold'],
  ['HoldUntil', 'Hold until'],
  ['VacationHold', 'Vacation hold'],
  ['diffuse', 'Diffuse'],
  ['locked', 'Locked'],
  ['HVACMode', 'HVAC mode'],
  ['eco-mode', 'Eco mode'],
];

export const FRAME_CLIMATE_CASES: readonly {
  name: string;
  climate: { state: string; hvacAction?: string; target?: number };
  shows: FrameClimateStatus;
}[] = [
  {
    name: 'idle in cool',
    climate: { state: 'cool', hvacAction: 'idle', target: 71 },
    shows: { icon: 'snowflake', tone: 'quiet', text: 'Idle, cool at 71°' },
  },
  {
    name: 'cooling',
    climate: { state: 'cool', hvacAction: 'cooling', target: 71 },
    shows: { icon: 'snowflake', tone: 'cool', text: 'Cooling to 71°' },
  },
  {
    name: 'heating',
    climate: { state: 'heat', hvacAction: 'heating', target: 71 },
    shows: { icon: 'flame', tone: 'heat', text: 'Heating to 71°' },
  },
  {
    name: 'preheating, to the half degree',
    climate: { state: 'heat', hvacAction: 'preheating', target: 21.3 },
    shows: { icon: 'flame', tone: 'heat', text: 'Heating to 21.5°' },
  },
  {
    name: 'heating with no target',
    climate: { state: 'heat', hvacAction: 'heating' },
    shows: { icon: 'flame', tone: 'heat', text: 'Heating' },
  },
  {
    name: 'idle in heat and cool',
    climate: { state: 'heat_cool', hvacAction: 'idle', target: 71 },
    shows: { icon: 'thermometer', tone: 'quiet', text: 'Idle, heat and cool at 71°' },
  },
  {
    name: 'idle drying',
    climate: { state: 'dry', hvacAction: 'idle', target: 71 },
    shows: { icon: 'droplet', tone: 'quiet', text: 'Idle, dry at 71°' },
  },
  {
    name: 'a thermostat that reports no action',
    climate: { state: 'heat', target: 70 },
    shows: { icon: 'flame', tone: 'quiet', text: 'Heat at 70°' },
  },
  {
    name: 'fan only, with no action or target',
    climate: { state: 'fan_only' },
    shows: { icon: 'fan', tone: 'quiet', text: 'Fan only' },
  },
  {
    name: 'off',
    climate: { state: 'off', hvacAction: 'off', target: 71 },
    shows: { icon: 'power', tone: 'quiet', text: 'Off' },
  },
];

export const FRAME_STATE_TEXT_CASES: readonly (Stated & { shows: string })[] = [
  { kind: 'light', state: 'on', brightness: 80.4, shows: 'On, 80%' },
  { kind: 'light', state: 'on', shows: 'On' },
  { kind: 'light', state: 'off', brightness: 80, shows: 'Off' },
  { kind: 'switch', state: 'unavailable', shows: 'Unavailable' },
  { kind: 'lock', state: 'locked', shows: 'Locked' },
  { kind: 'cover', state: 'open', shows: 'Open' },
  { kind: 'binary_sensor', state: 'on', shows: 'Open' },
  { kind: 'media', state: 'playing', mediaTitle: 'Morning', shows: 'Playing, Morning' },
  { kind: 'person', state: 'home', shows: 'Home' },
  { kind: 'person', state: 'not_home', shows: 'Away' },
  { kind: 'person', state: 'Work', shows: 'Work' },
  { kind: 'sensor', state: '21.456', unit: '°C', shows: '21.5°' },
  { kind: 'sensor', state: 'high', unit: 'ppm', shows: 'high ppm' },
  { kind: 'sensor', state: 'low_battery', shows: 'Low battery' },
];
