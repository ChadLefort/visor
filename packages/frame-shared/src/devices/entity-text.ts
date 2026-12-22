import type { FrameEntity } from '../wire/frame';
import { readingText } from './format';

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
  off: 'power',
  cool: 'snowflake',
  heat: 'flame',
  fan_only: 'fan',
  dry: 'droplet',
};

export const climateModeIcon = (mode: string) => MODE_ICONS[mode] ?? 'thermometer';

export const halfDegrees = (value: number) => `${Math.round(value * 2) / 2}°`;

type FrameClimateStatus = {
  icon: ClimateIcon;
  tone: 'heat' | 'cool' | 'quiet';
  text: string;
};

type Climate = Pick<FrameEntity, 'state' | 'hvacAction' | 'target'>;

export const climateAction = ({ state, hvacAction }: Omit<Climate, 'target'>) => {
  if (state === 'off' || hvacAction === 'off') return 'Off';

  if (hvacAction === 'heating' || hvacAction === 'preheating') return 'Heating';

  if (hvacAction === 'cooling') return 'Cooling';

  return hvacAction === undefined ? humanize(state) : 'Idle';
};

export const climateStatus = ({ state, hvacAction, target }: Climate): FrameClimateStatus => {
  const action = climateAction({ state, hvacAction });
  const degrees = target === undefined ? '' : halfDegrees(target);

  switch (action) {
    case 'Off':
      return { icon: 'power', tone: 'quiet', text: 'Off' };
    case 'Heating':
      return { icon: 'flame', tone: 'heat', text: degrees ? `Heating to ${degrees}` : 'Heating' };
    case 'Cooling':
      return {
        icon: 'snowflake',
        tone: 'cool',
        text: degrees ? `Cooling to ${degrees}` : 'Cooling',
      };
  }

  const at = degrees ? ` at ${degrees}` : '';

  return {
    icon: climateModeIcon(state),
    tone: 'quiet',
    text: action === 'Idle' ? `Idle, ${humanize(state).toLowerCase()}${at}` : `${action}${at}`,
  };
};

type Stated = Pick<FrameEntity, 'state'> & {
  kind: string;
  unit?: string | undefined;
  brightness?: number | undefined;
  mediaTitle?: string | undefined;
  hvacAction?: string | undefined;
  target?: number | undefined;
};

export const stateWords = ({
  kind,
  state,
  unit,
  brightness,
  mediaTitle,
  hvacAction,
  target,
}: Stated) => {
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
    case 'climate':
      return climateStatus({ state, hvacAction, target }).text;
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
  action: string;
  shows: FrameClimateStatus;
}[] = [
  {
    name: 'idle in cool',
    climate: { state: 'cool', hvacAction: 'idle', target: 71 },
    action: 'Idle',
    shows: { icon: 'snowflake', tone: 'quiet', text: 'Idle, cool at 71°' },
  },
  {
    name: 'cooling',
    climate: { state: 'cool', hvacAction: 'cooling', target: 71 },
    action: 'Cooling',
    shows: { icon: 'snowflake', tone: 'cool', text: 'Cooling to 71°' },
  },
  {
    name: 'heating',
    climate: { state: 'heat', hvacAction: 'heating', target: 71 },
    action: 'Heating',
    shows: { icon: 'flame', tone: 'heat', text: 'Heating to 71°' },
  },
  {
    name: 'preheating, to the half degree',
    climate: { state: 'heat', hvacAction: 'preheating', target: 21.3 },
    action: 'Heating',
    shows: { icon: 'flame', tone: 'heat', text: 'Heating to 21.5°' },
  },
  {
    name: 'heating with no target',
    climate: { state: 'heat', hvacAction: 'heating' },
    action: 'Heating',
    shows: { icon: 'flame', tone: 'heat', text: 'Heating' },
  },
  {
    name: 'idle in heat and cool',
    climate: { state: 'heat_cool', hvacAction: 'idle', target: 71 },
    action: 'Idle',
    shows: { icon: 'thermometer', tone: 'quiet', text: 'Idle, heat and cool at 71°' },
  },
  {
    name: 'idle drying',
    climate: { state: 'dry', hvacAction: 'idle', target: 71 },
    action: 'Idle',
    shows: { icon: 'droplet', tone: 'quiet', text: 'Idle, dry at 71°' },
  },
  {
    name: 'a thermostat that reports no action',
    climate: { state: 'heat', target: 70 },
    action: 'Heat',
    shows: { icon: 'flame', tone: 'quiet', text: 'Heat at 70°' },
  },
  {
    name: 'fan only, with no action or target',
    climate: { state: 'fan_only' },
    action: 'Fan only',
    shows: { icon: 'fan', tone: 'quiet', text: 'Fan only' },
  },
  {
    name: 'off',
    climate: { state: 'off', hvacAction: 'off', target: 71 },
    action: 'Off',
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
  { kind: 'climate', state: 'heat', hvacAction: 'preheating', target: 70, shows: 'Heating to 70°' },
  { kind: 'climate', state: 'heat_cool', shows: 'Heat and cool' },
  { kind: 'person', state: 'home', shows: 'Home' },
  { kind: 'person', state: 'not_home', shows: 'Away' },
  { kind: 'person', state: 'Work', shows: 'Work' },
  { kind: 'sensor', state: '21.456', unit: '°C', shows: '21.5°' },
  { kind: 'sensor', state: 'high', unit: 'ppm', shows: 'high ppm' },
  { kind: 'sensor', state: 'low_battery', shows: 'Low battery' },
];
