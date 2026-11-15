import { FRAME_LIGHT_STEPS, type FrameCard, type FrameEntity } from './frame';

/** A light card's five quick brightness steps: the owner's, else `FRAME_LIGHT_STEPS`. */
export const lightSteps = (card: Pick<FrameCard, 'steps'>): readonly number[] =>
  card.steps ?? FRAME_LIGHT_STEPS;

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

/** The color temperatures a light's screen offers, in kelvin, with the bulb color each shows. */
export const FRAME_WHITES = [
  { kelvin: 2200, label: 'Warm', color: '#ffc98a' },
  { kelvin: 2700, label: 'Soft white', color: '#ffd9a8' },
  { kelvin: 4000, label: 'Neutral', color: '#fff1d6' },
  { kelvin: 5500, label: 'Daylight', color: '#e6eeff' },
] as const;

/** The whites a light can make, from its color temperature range. */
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

/** What color a light is giving off: its RGB, else its nearest white, else a soft white. */
export const bulbColor = (entity: Pick<FrameEntity, 'rgb' | 'colorTemp'> | undefined) => {
  if (entity?.rgb) return `#${entity.rgb.map(hex).join('')}`;

  const kelvin = entity?.colorTemp;

  if (kelvin === undefined) return FRAME_WHITES[1].color;

  return FRAME_WHITES.reduce((best: (typeof FRAME_WHITES)[number], white) =>
    Math.abs(white.kelvin - kelvin) < Math.abs(best.kelvin - kelvin) ? white : best,
  ).color;
};

/** `#rrggbb` taken toward black, for text that reads on a light's own color. */
export const shade = (color: string, share: number) =>
  `#${[1, 3, 5].map((start) => hex(Number.parseInt(color.slice(start, start + 2), 16) * share)).join('')}`;

/** `dimmable`'s and `bulbColor`'s cases, which the native port checks itself against. */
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
