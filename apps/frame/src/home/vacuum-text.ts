import { humanize } from '@visor/frame-shared/devices/entity-text';
import type { FrameVacuumPart, FrameVacuumUpkeep } from '@visor/frame-shared/devices/vacuum';

export type FrameVacuumPhase = 'cleaning' | 'home' | 'docked' | 'paused' | 'idle' | 'needs';

export const vacuumPhase = (state: string): FrameVacuumPhase => {
  switch (state) {
    case 'cleaning':
      return 'cleaning';
    case 'returning':
      return 'home';
    case 'docked':
      return 'docked';
    case 'paused':
      return 'paused';
    case 'error':
      return 'needs';
    default:
      return 'idle';
  }
};

const PHASES: Record<FrameVacuumPhase, string> = {
  cleaning: 'Cleaning',
  home: 'Heading home',
  docked: 'Docked',
  paused: 'Paused',
  idle: 'Idle',
  needs: 'Needs you',
};

export const vacuumStatus = (state: string, battery?: number) => {
  if (state === 'unavailable') return 'Unavailable';

  const phase = vacuumPhase(state);

  return battery === undefined || phase === 'needs'
    ? PHASES[phase]
    : `${PHASES[phase]}, ${Math.round(battery)}%`;
};

const OPTION_NAMES: Record<string, string> = {
  vac_and_mop: 'Vacuum and mop',
  max_plus: 'Max+',
  deep_plus: 'Deep+',
  smart_mode: 'Smart',
};

export const vacuumOptionLabel = (option: string) => OPTION_NAMES[option] ?? humanize(option);

// oxlint-disable-next-line visor/comments -- vacuum makers' apps set what custom levels mean
// Set up in the vacuum's own app, so they mean nothing picked here.
const CUSTOM = new Set(['custom', 'custom_water_flow']);

export const shownVacuumOptions = (options: readonly string[] | undefined, current?: string) =>
  options?.filter((option) => !CUSTOM.has(option) || option === current);

const DUE_PERCENT = 15;

type Part = Pick<FrameVacuumPart, 'kind' | 'hours' | 'percent'>;

export const partDue = (part: Part) =>
  part.percent === undefined ? part.hours === 0 : part.percent <= DUE_PERCENT;

const hoursText = (hours: number) =>
  `${hours >= 10 ? Math.round(hours) : Math.round(hours * 10) / 10} h left`;

export const partText = (part: Part) => {
  if (partDue(part)) return part.kind === 'sensor' ? 'Clean soon' : 'Replace soon';

  return part.hours === undefined
    ? `${Math.round(part.percent ?? 0)}% left`
    : hoursText(part.hours);
};

type Fact = Pick<NonNullable<FrameVacuumUpkeep['dock']>[number], 'on' | 'problem'>;

export const factText = (fact: Fact) => {
  if (fact.problem) return fact.on ? 'Check it' : 'Fine';

  return fact.on ? 'Attached' : 'Not attached';
};

export const factWants = (fact: Fact) => fact.problem === fact.on;

export const lengthText = (minutes: number) => {
  const whole = Math.round(minutes);
  const hours = Math.floor(whole / 60);
  const rest = whole % 60;

  if (!hours) return `${rest} min`;

  return rest ? `${hours} h ${rest} min` : `${hours} h`;
};

const count = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export const totalText = (value: number, unit?: string) =>
  unit ? `${count.format(value)} ${unit}` : count.format(value);

const twelve = (time: string) => {
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  const half = hour < 12 ? 'AM' : 'PM';

  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${half}`;
};

export const hoursSpan = (from: string, to: string) => `${twelve(from)} to ${twelve(to)}`;

export const FRAME_VACUUM_STATUS_CASES: readonly {
  state: string;
  battery?: number;
  shows: string;
}[] = [
  { state: 'docked', battery: 87, shows: 'Docked, 87%' },
  { state: 'returning', battery: 86.6, shows: 'Heading home, 87%' },
  { state: 'cleaning', battery: 40, shows: 'Cleaning, 40%' },
  { state: 'paused', shows: 'Paused' },
  { state: 'error', battery: 87, shows: 'Needs you' },
  { state: 'idle', shows: 'Idle' },
  { state: 'something_new', shows: 'Idle' },
  { state: 'unavailable', battery: 87, shows: 'Unavailable' },
];

export const FRAME_VACUUM_OPTION_CASES: readonly (readonly [option: string, shows: string])[] = [
  ['vac_and_mop', 'Vacuum and mop'],
  ['max_plus', 'Max+'],
  ['deep_plus', 'Deep+'],
  ['smart_mode', 'Smart'],
  ['balanced', 'Balanced'],
  ['custom_water_flow', 'Custom water flow'],
];

export const FRAME_VACUUM_SHOWN_OPTIONS_CASES: readonly {
  options: readonly string[];
  current?: string;
  shows: readonly string[];
}[] = [
  { options: ['quiet', 'balanced', 'custom'], current: 'balanced', shows: ['quiet', 'balanced'] },
  {
    options: ['quiet', 'balanced', 'custom'],
    current: 'custom',
    shows: ['quiet', 'balanced', 'custom'],
  },
  { options: ['low', 'custom_water_flow'], shows: ['low'] },
];

export const FRAME_UPKEEP_PART_CASES: readonly { part: Part; due: boolean; shows: string }[] = [
  { part: { kind: 'brush', hours: 212, percent: 71 }, due: false, shows: '212 h left' },
  { part: { kind: 'brush', hours: 3.94 }, due: false, shows: '3.9 h left' },
  { part: { kind: 'brush', hours: 4 }, due: false, shows: '4 h left' },
  { part: { kind: 'filter', percent: 43 }, due: false, shows: '43% left' },
  { part: { kind: 'filter', percent: 42.6 }, due: false, shows: '43% left' },
  { part: { kind: 'brush', hours: 20, percent: 10 }, due: true, shows: 'Replace soon' },
  { part: { kind: 'brush', percent: 15 }, due: true, shows: 'Replace soon' },
  { part: { kind: 'sensor', hours: 3.9, percent: 13 }, due: true, shows: 'Clean soon' },
  { part: { kind: 'brush', hours: 0 }, due: true, shows: 'Replace soon' },
  { part: { kind: 'other' }, due: false, shows: '0% left' },
];

export const FRAME_UPKEEP_FACT_CASES: readonly (Fact & { shows: string; wants: boolean })[] = [
  { on: true, problem: false, shows: 'Attached', wants: false },
  { on: false, problem: false, shows: 'Not attached', wants: true },
  { on: false, problem: true, shows: 'Fine', wants: false },
  { on: true, problem: true, shows: 'Check it', wants: true },
];

export const FRAME_UPKEEP_TEXT_CASES: {
  length: readonly (readonly [minutes: number, shows: string])[];
  total: readonly { value: number; unit?: string; shows: string }[];
  span: readonly { from: string; to: string; shows: string }[];
} = {
  length: [
    [46, '46 min'],
    [92, '1 h 32 min'],
    [120, '2 h'],
    [59.6, '1 h'],
  ],
  total: [
    { value: 6240, unit: 'm²', shows: '6,240 m²' },
    { value: 212, shows: '212' },
    { value: 212, unit: '', shows: '212' },
    { value: 1187.4, shows: '1,187' },
  ],
  span: [
    { from: '22:00', to: '08:00', shows: '10:00 PM to 8:00 AM' },
    { from: '00:30', to: '12:00', shows: '12:30 AM to 12:00 PM' },
  ],
};
