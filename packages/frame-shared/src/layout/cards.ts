import { FRAME_GRID, FRAME_PANEL } from '../wire/frame';

export type CardSize = {
  w: number;
  h: number;
  cell?: { width: number; height: number };
};

/** A tab's cells under its area chips: 1264 px across 16 columns, 648 px down 9 rows. */
export const CHIPS_CELL = { width: 79, height: 72 } as const;

export const cardBox = ({ w, h, cell }: CardSize) => ({
  width: w * (cell?.width ?? FRAME_GRID.cell) - 16,
  height: h * (cell?.height ?? FRAME_GRID.cell) - 16,
});

export const climateVariant = ({ w, h }: CardSize) =>
  w >= 5 && h >= 4 ? 'dial' : w >= 6 ? 'row' : 'small';

export const sensorVariant = ({ w }: CardSize) => (w >= 5 ? 'graph' : 'value');

export const lightVariant = ({ h }: CardSize) => (h >= 4 ? 'bar' : 'small');

export const stepButtons = ({ w, h }: CardSize) => w >= 4 && h >= 3;

const innerWidth = (size: CardSize) => cardBox(size).width - 40;

export const hoursShown = (size: CardSize) =>
  Math.min(12, Math.max(3, Math.floor(innerWidth(size) / 56)));

export const eventsVariant = ({ w, h }: CardSize) => (w >= 8 && h >= 4 ? 'next' : 'list');

export const titled = ({ h }: CardSize) => h >= 2;

export const needsVariant = ({ w, h }: CardSize) => (w >= 4 && h >= 3 ? 'list' : 'pill');

export const weatherNowVariant = ({ w, h }: CardSize) =>
  w >= 4 && h >= 6 ? 'full' : w >= 4 && h >= 3 ? 'medium' : 'small';

export const cameraVariant = ({ w, h }: CardSize) => (w >= 4 && h >= 3 ? 'live' : 'small');

export const serverParts = ({ w, h }: CardSize) => ({
  row: h < 3,
  os: h >= 5,
  details: h >= 4,
  foot: h >= 4 && w >= 5,
});

export const busyRows = (size: CardSize) =>
  Math.max(1, Math.floor((cardBox(size).height - 76) / 52));

export const panelLook = (opacity: number, blur: number) => ({
  opacity: opacity / 100,
  strong: Math.min(100, opacity + FRAME_PANEL.strongLift) / 100,
  blur,
});

const between = (low: number, value: number, high: number) => Math.min(Math.max(value, low), high);

export const nowLook = (size: CardSize) => {
  const { width, height } = cardBox(size);
  const pad = Math.round(between(16, 0.06 * Math.min(width, height), 32));
  const inner = { width: width - 2 * pad, height: height - 2 * pad };
  const variant = weatherNowVariant(size);

  if (variant === 'small') {
    // "48°" is about 1.65 times its size across, the icon 0.72 of it and 28 px from it.
    const temperature = Math.floor(
      between(40, Math.min((inner.width - 28) / 2.4, inner.height), 200),
    );

    return {
      pad,
      temperature,
      icon: Math.round(temperature * 0.72),
      sky: 0,
      label: false,
      rain: false,
      readings: 0,
      perRow: 0,
    };
  }

  const sky = variant === 'full' ? Math.round(height * 0.45) : height;
  // Vertical budget on the sky: condition (31), footer (27), gaps (16), Now label (35, needs >=72 px temp), rain hint (30, needs >=96 px temp).
  const words = sky - 2 * pad - 31 - 27 - 16;
  const label = words - 35 >= 72;
  const rain = words - (label ? 35 : 0) - 30 >= 96;
  const room = words - (label ? 35 : 0) - (rain ? 30 : 0);

  const temperature = Math.floor(between(40, Math.min(inner.width / 2.6, room), 200));

  const perRow = inner.width >= 360 ? 2 : 1;
  const rows = variant === 'full' ? Math.floor((height - sky - pad) / 72) : 0;

  return {
    pad,
    temperature,
    icon: Math.round(temperature * 0.72),
    sky,
    label,
    rain,
    readings: Math.min(6, Math.max(0, rows) * perRow),
    perRow,
  };
};

export const FRAME_DIAL_RANGES = {
  celsius: { min: 10, max: 32 },
  fahrenheit: { min: 50, max: 90 },
} as const;

export const dialRange = (unit: string | undefined) =>
  unit === '°C' ? FRAME_DIAL_RANGES.celsius : FRAME_DIAL_RANGES.fahrenheit;

export type TimelineBlock = { id: string; from: number; to: number };

export const hitTimelineBlock = (
  blocks: readonly TimelineBlock[],
  x: number,
  y: number,
  width: number,
  touchWidth = 48,
  maxY = 48,
): string | undefined => {
  if (width <= 0 || y < 0 || y > maxY) return undefined;

  let direct: { id: string; span: number } | undefined;

  for (const block of blocks) {
    const left = block.from * width;
    const right = block.to * width;

    if (x >= left && x <= right) {
      const span = right - left;

      if (!direct || span <= direct.span) direct = { id: block.id, span };
    }
  }

  if (direct) return direct.id;

  let best: { id: string; distance: number } | undefined;

  for (const block of blocks) {
    const left = block.from * width;
    const right = block.to * width;
    const pad = Math.max(0, (touchWidth - (right - left)) / 2);

    if (x < left - pad || x > right + pad) continue;

    const distance = x < left ? left - x : x - right;

    if (!best || distance < best.distance) best = { id: block.id, distance };
  }

  return best?.id;
};

type TimelineHitCase = {
  name: string;
  blocks: readonly TimelineBlock[];
  x: number;
  y: number;
  width: number;
  touchWidth: number;
  maxY: number;
  hit: string | undefined;
};

export const FRAME_TIMELINE_HIT_CASES: readonly TimelineHitCase[] = [
  {
    name: 'direct hit inside a wide block',
    blocks: [{ id: 'a', from: 0.2, to: 0.4 }],
    x: 150,
    y: 16,
    width: 600,
    touchWidth: 48,
    maxY: 48,
    hit: 'a',
  },
  {
    name: 'expanded touch target catches a narrow block',
    blocks: [{ id: 'short', from: 0.5, to: 0.515 }],
    x: 286,
    y: 36,
    width: 600,
    touchWidth: 48,
    maxY: 48,
    hit: 'short',
  },
  {
    name: 'tap between two close narrow blocks picks the nearest edge',
    blocks: [
      { id: 'first', from: 0.5, to: 0.51 },
      { id: 'second', from: 0.54, to: 0.55 },
    ],
    x: 318,
    y: 15,
    width: 600,
    touchWidth: 48,
    maxY: 48,
    hit: 'second',
  },
  {
    name: 'overlapping direct hit picks the narrower block',
    blocks: [
      { id: 'long', from: 0.1, to: 0.6 },
      { id: 'inner', from: 0.2, to: 0.3 },
    ],
    x: 150,
    y: 12,
    width: 600,
    touchWidth: 48,
    maxY: 48,
    hit: 'inner',
  },
  {
    name: 'tap below the track ignores blocks',
    blocks: [{ id: 'a', from: 0.2, to: 0.4 }],
    x: 150,
    y: 60,
    width: 600,
    touchWidth: 48,
    maxY: 48,
    hit: undefined,
  },
  {
    name: 'tap outside expanded touch target misses',
    blocks: [{ id: 'short', from: 0.5, to: 0.51 }],
    x: 200,
    y: 15,
    width: 600,
    touchWidth: 48,
    maxY: 48,
    hit: undefined,
  },
];

type SizeCase = readonly [w: number, h: number, shows: string];

export const FRAME_SIZE_CASES: Readonly<Record<string, readonly SizeCase[]>> = {
  climate: [
    [3, 2, 'small'],
    [5, 3, 'small'],
    [4, 9, 'small'],
    [6, 2, 'row'],
    [6, 3, 'row'],
    [5, 4, 'dial'],
    [6, 9, 'dial'],
  ],
  sensor: [
    [4, 2, 'value'],
    [5, 2, 'graph'],
  ],
  light: [
    [4, 3, 'small'],
    [3, 4, 'bar'],
  ],
  stepButtons: [
    [3, 3, 'false'],
    [4, 2, 'false'],
    [4, 3, 'true'],
  ],
  hours: [
    [2, 4, '3'],
    [4, 4, '4'],
    [6, 4, '7'],
    [7, 4, '9'],
    [8, 4, '10'],
    [9, 4, '11'],
    [10, 4, '12'],
    [16, 4, '12'],
  ],
  hoursUnderChips: [
    [6, 4, '7'],
    [7, 4, '8'],
    [10, 4, '12'],
  ],
  events: [
    [7, 4, 'list'],
    [8, 3, 'list'],
    [8, 4, 'next'],
  ],
  titled: [
    [5, 1, 'false'],
    [5, 2, 'true'],
  ],
  needs: [
    [3, 3, 'pill'],
    [4, 2, 'pill'],
    [4, 3, 'list'],
  ],
  weatherNow: [
    [3, 3, 'small'],
    [4, 2, 'small'],
    [4, 3, 'medium'],
    [3, 6, 'small'],
    [4, 6, 'full'],
  ],
  camera: [
    [3, 3, 'small'],
    [4, 2, 'small'],
    [4, 3, 'live'],
  ],
  server: [
    [5, 2, 'row'],
    [5, 3, 'meters'],
    [4, 4, 'details'],
    [5, 4, 'details foot'],
    [5, 5, 'details foot os'],
  ],
};
