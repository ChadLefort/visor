// What a card shows at its size, as both frames draw it and Settings previews it.

/**
 * A card's footprint on the frame's grid, in cells, and the cells' size in px when they aren't the
 * usual 80: a tab with area chips fits its rows under them in 79 by 72 cells.
 */
export type CardSize = {
  w: number;
  h: number;
  cell?: { width: number; height: number };
};

/** A tab's cells under its area chips: 1264 px across 16 columns, 648 px down 9 rows. */
export const CHIPS_CELL = { width: 79, height: 72 } as const;

/** A card's size in px at scale 1: its cells less the 8 px margin on each side. */
export const cardBox = ({ w, h, cell }: CardSize) => ({
  width: w * (cell?.width ?? 80) - 16,
  height: h * (cell?.height ?? 80) - 16,
});

/** What a thermostat shows at its size: the number, a row with its steps, or the dial. */
export const climateVariant = ({ w, h }: CardSize) =>
  w >= 5 && h >= 4 ? 'dial' : w >= 6 ? 'row' : 'small';

/** A numeric sensor shows its last day as a graph once it's wide enough. */
export const sensorVariant = ({ w }: CardSize) => (w >= 5 ? 'graph' : 'value');

/** A light grows its tall brightness bar once it's four rows high. */
export const lightVariant = ({ h }: CardSize) => (h >= 4 ? 'bar' : 'small');

/** A light card has room for its five quick steps as buttons from three rows high and four wide. */
export const stepButtons = ({ w, h }: CardSize) => w >= 4 && h >= 3;

// A card's inner width in px at scale 1: its cells less its margins and 20 px padding each side.
const innerWidth = (size: CardSize) => cardBox(size).width - 40;

/** How many of the next 12 hours fit across the hourly card, a column at least 56 px wide. */
export const hoursShown = (size: CardSize) =>
  Math.min(12, Math.max(3, Math.floor(innerWidth(size) / 56)));

/** Events: a list, or from 8 wide and 4 tall the next one big with the day as a line under it. */
export const eventsVariant = ({ w, h }: CardSize) => (w >= 8 && h >= 4 ? 'next' : 'list');

/** Over the photos a list card names itself, as on a tab, from two rows high. */
export const titled = ({ h }: CardSize) => h >= 2;

/** Over the photos, needs are a pill; from 4 by 3 they list what they are, without buttons. */
export const needsVariant = ({ w, h }: CardSize) => (w >= 4 && h >= 3 ? 'list' : 'pill');

/** The weather now: icon and temperature; then on its sky; then with its readings under the sky. */
export const weatherNowVariant = ({ w, h }: CardSize) =>
  w >= 4 && h >= 6 ? 'full' : w >= 4 && h >= 3 ? 'medium' : 'small';

/** A camera card plays its live view once it's at least 4 by 3; smaller, it shows a still. */
export const cameraVariant = ({ w, h }: CardSize) => (w >= 4 && h >= 3 ? 'live' : 'small');

/**
 * What a server card has room for: its meters side by side when it's two rows tall, under one
 * another from three, each meter's sizes from four, its OS from five, and its foot of network and
 * the rest from four tall and five wide.
 */
export const serverParts = ({ w, h }: CardSize) => ({
  row: h < 3,
  os: h >= 5,
  details: h >= 4,
  foot: h >= 4 && w >= 5,
});

/** How many whole 52 px rows of containers fit under the busiest containers card's title. */
export const busyRows = (size: CardSize) =>
  Math.max(1, Math.floor((cardBox(size).height - 76) / 52));

/**
 * The owner's panels over the photos as fractions: the theme's background at `opacity` percent in
 * each, a step more in the small Needs pill, and the photo behind them blurred `blur` px.
 */
export const panelLook = (opacity: number, blur: number) => ({
  opacity: opacity / 100,
  strong: Math.min(100, opacity + 16) / 100,
  blur,
});

const between = (low: number, value: number, high: number) => Math.min(Math.max(value, low), high);

/**
 * The weather now card's look at its size, in px at scale 1: its padding; how tall its sky is (all
 * of it, or 45% of a full card, as the full weather's Now card); on the sky, whether the Now label
 * and the rain hint fit, and the temperature as big as the card's width and the rest allow (its
 * icon in proportion beside it when small); and under a full card's sky, how many readings fit,
 * two to a row when it's wide enough.
 */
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
  // On the sky: the condition (31 px) and the foot's line (27), and the Now label (27) and the
  // rain hint (30) when there's still room for a 72 px temperature with them.
  const words = sky - 2 * pad - 31 - 27 - 16;
  const label = words - 35 >= 72;
  const rain = words - (label ? 35 : 0) - 30 >= 96;
  const room = words - (label ? 35 : 0) - (rain ? 30 : 0);

  // On a sky the number leaves the right side to the backdrop's shapes.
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

/** The setpoints a thermostat's dial spans when Home Assistant gives no limits, by its unit. */
export const FRAME_DIAL_RANGES = {
  celsius: { min: 10, max: 32 },
  fahrenheit: { min: 50, max: 90 },
} as const;

export const dialRange = (unit: string | undefined) =>
  unit === '°C' ? FRAME_DIAL_RANGES.celsius : FRAME_DIAL_RANGES.fahrenheit;

type SizeCase = readonly [w: number, h: number, shows: string];

/**
 * What each rule above shows at sizes either side of where it changes, on 80 px cells, and for
 * `hoursUnderChips` on the 79 px cells under area chips: the cases both frames' rules are checked
 * against. Booleans and counts are written as text, and a
 * server card as `row`, `meters`, or `details` with `foot` and `os` when it has them.
 */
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
