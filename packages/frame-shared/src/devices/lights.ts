import { FRAME_LIGHT_STEPS } from '../wire/frame';
import type { FrameCard, FrameEntity } from '../wire/frame';

export const lightSteps = (card: Pick<FrameCard, 'steps'>): readonly number[] =>
  card.steps ?? FRAME_LIGHT_STEPS;

export const FRAME_LIGHT_STEP_RULES = { snap: 3, lit: 2, reach: 24 } as const;

const nearest = (steps: readonly number[], distance: (step: number) => number) =>
  steps.reduce<number | undefined>(
    (best, step) => (best === undefined || distance(step) < distance(best) ? step : best),
    undefined,
  );

export const trackLevel = (at: number, length: number) =>
  Math.max(0, Math.min(100, Math.round((at / Math.max(length, 1)) * 100)));

export const tapLevel = (
  at: number,
  length: number,
  steps: readonly number[],
  reach: number = FRAME_LIGHT_STEP_RULES.reach,
) => {
  const mark = (step: number) => Math.abs((step / 100) * length - at);
  const step = nearest(steps, mark);

  return step !== undefined && mark(step) <= reach ? step : trackLevel(at, length);
};

export const dragLevel = (level: number, steps: readonly number[]) => {
  const step = nearest(steps, (candidate) => Math.abs(candidate - level));

  return step !== undefined && Math.abs(step - level) <= FRAME_LIGHT_STEP_RULES.snap ? step : level;
};

export const activeStep = (level: number, steps: readonly number[]) =>
  steps.find((step) => Math.abs(step - level) <= FRAME_LIGHT_STEP_RULES.lit);

export const FRAME_LIGHT_STEP_CASES: {
  tap: readonly { at: number; length: number; steps?: readonly number[]; shows: number }[];
  drag: readonly { level: number; steps?: readonly number[]; shows: number }[];
  lit: readonly { level: number; shows: number | undefined }[];
} = {
  tap: [
    { at: 90, length: 300, shows: 30 },
    { at: 110, length: 300, shows: 30 },
    { at: 70, length: 300, shows: 30 },
    { at: 115, length: 300, shows: 38 },
    { at: -20, length: 300, shows: 0 },
    { at: 320, length: 300, shows: 100 },
    { at: 150, length: 300, steps: [], shows: 50 },
    { at: 143, length: 400, shows: 30 },
    { at: 95, length: 400, shows: 24 },
    { at: 290, length: 400, shows: 75 },
    { at: 12, length: 100, shows: 10 },
    { at: 26, length: 100, shows: 30 },
  ],
  drag: [
    { level: 28, shows: 30 },
    { level: 33, shows: 30 },
    { level: 34, shows: 34 },
    { level: 62, shows: 62 },
    { level: 98, shows: 100 },
    { level: 13, steps: [10, 14, 50, 75, 100], shows: 14 },
  ],
  lit: [
    { level: 29, shows: 30 },
    { level: 31, shows: 30 },
    { level: 32, shows: 30 },
    { level: 33, shows: undefined },
    { level: 62, shows: undefined },
    { level: 75, shows: 75 },
  ],
};

type Light = Pick<
  FrameEntity,
  'kind' | 'dimmable' | 'brightness' | 'colorTemp' | 'minColorTemp' | 'rgb'
>;

/**
 * Whether a light dims: Visor's `dimmable`, from Home Assistant's color modes, which holds while
 * it's off. From a Visor that doesn't send it, a guess: Home Assistant sends brightness only while
 * a dimmable light is on, so an off one counts when it has a white range or a color.
 */
export const dimmable = (entity: Light) =>
  entity.kind === 'light' &&
  (entity.dimmable ??
    (entity.brightness !== undefined ||
      entity.colorTemp !== undefined ||
      entity.minColorTemp !== undefined ||
      entity.rgb !== undefined));

export const FRAME_WHITES = [
  { kelvin: 2200, label: 'Warm', color: '#ffc98a' },
  { kelvin: 2700, label: 'Soft white', color: '#ffd9a8' },
  { kelvin: 4000, label: 'Neutral', color: '#fff1d6' },
  { kelvin: 5500, label: 'Daylight', color: '#e6eeff' },
] as const;

export const whitesFor = (entity: Pick<FrameEntity, 'minColorTemp' | 'maxColorTemp'>) => {
  const { minColorTemp: low, maxColorTemp: high } = entity;

  return low === undefined || high === undefined
    ? []
    : FRAME_WHITES.filter(({ kelvin }) => kelvin >= low && kelvin <= high);
};

const hex = (value: number) =>
  Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, '0');

export const bulbColor = (entity: Pick<FrameEntity, 'rgb' | 'colorTemp'> | undefined) => {
  if (entity?.rgb) return `#${entity.rgb.map(hex).join('')}`;

  const kelvin = entity?.colorTemp;

  if (kelvin === undefined) return FRAME_WHITES[1].color;

  return FRAME_WHITES.reduce((best: (typeof FRAME_WHITES)[number], white) =>
    Math.abs(white.kelvin - kelvin) < Math.abs(best.kelvin - kelvin) ? white : best,
  ).color;
};

export const shade = (color: string, share: number) =>
  `#${[1, 3, 5].map((start) => hex(Number.parseInt(color.slice(start, start + 2), 16) * share)).join('')}`;

export const FRAME_LIGHT_CASES: readonly {
  name: string;
  light: Omit<Light, 'kind'> & { kind?: FrameEntity['kind'] };
  dimmable: boolean;
  color: string;
}[] = [
  {
    name: 'an off light Visor says dims',
    light: { dimmable: true },
    dimmable: true,
    color: '#ffd9a8',
  },
  {
    name: 'a light Visor says only switches',
    light: { dimmable: false, brightness: 80 },
    dimmable: false,
    color: '#ffd9a8',
  },
  {
    name: 'from an older Visor, a light at a brightness',
    light: { brightness: 40 },
    dimmable: true,
    color: '#ffd9a8',
  },
  {
    name: 'from an older Visor, an off light with a white range',
    light: { minColorTemp: 2200 },
    dimmable: true,
    color: '#ffd9a8',
  },
  { name: 'from an older Visor, a plain light', light: {}, dimmable: false, color: '#ffd9a8' },
  {
    name: 'a switch never dims',
    light: { kind: 'switch', brightness: 40 },
    dimmable: false,
    color: '#ffd9a8',
  },
  {
    name: 'a warm white',
    light: { dimmable: true, colorTemp: 2300 },
    dimmable: true,
    color: '#ffc98a',
  },
  {
    name: 'a daylight white',
    light: { dimmable: true, colorTemp: 6000 },
    dimmable: true,
    color: '#e6eeff',
  },
  {
    name: 'a color, clamped',
    light: { dimmable: true, rgb: [255, 0, 300] },
    dimmable: true,
    color: '#ff00ff',
  },
];
