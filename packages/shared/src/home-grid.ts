// Kept separate from frame-layout so Home does not pull frame modules into its bundle.
import { HOME_COLUMNS, HOME_GRID, type StoredHomeCard } from './home-cards';

type Size = { w: number; h: number };

type Spot = { x: number; y: number };

export type HomeBox = Spot & Size;

export type PlacedHomeCard<Card extends StoredHomeCard = StoredHomeCard> = Card & HomeBox;

export type HomeCardPreset = 'small' | 'medium' | 'large';

type Presets = Record<HomeCardPreset, Size>;

const presets = (small: [number, number], medium: [number, number], large: [number, number]) => ({
  small: { w: small[0], h: small[1] },
  medium: { w: medium[0], h: medium[1] },
  large: { w: large[0], h: large[1] },
});

// The frame's sizes for the same cards, from Settings, Frame, with its 16 columns kept to Home's 12.
const LIST = presets([4, 3], [5, 6], [6, 9]);

const PRESETS: Record<StoredHomeCard['kind'], Presets> = {
  needs: LIST,
  today: LIST,
  todos: LIST,
  working: LIST,
  clock: presets([3, 2], [5, 3], [8, 4]),
  weather: presets([3, 2], [4, 3], [6, 6]),
  server: presets([4, 3], [5, 4], [6, 5]),
  containers: presets([4, 3], [5, 4], [6, 6]),
};

const WEATHER_PRESETS = {
  now: PRESETS.weather,
  hourly: presets([8, 3], [10, 4], [12, 5]),
  daily: presets([8, 3], [10, 5], [12, 6]),
};

export const homeCardPresets = (card: Pick<StoredHomeCard, 'kind' | 'shows'>): Presets =>
  card.kind === 'weather' ? WEATHER_PRESETS[card.shows ?? 'now'] : PRESETS[card.kind];

export const homeBoxOf = (card: StoredHomeCard): HomeBox | undefined => {
  const { x, y, w, h } = card;

  return x === undefined || y === undefined || w === undefined || h === undefined
    ? undefined
    : [x, y, w, h].every(Number.isFinite)
      ? { x, y, w, h }
      : undefined;
};

const between = (low: number, value: number, high: number) => Math.min(Math.max(value, low), high);

const whole = (low: number, value: number, high: number) =>
  Number.isFinite(value) ? between(low, Math.round(value), high) : low;

export const clampHomeBox = ({ x, y, w, h }: HomeBox): HomeBox => {
  const width = whole(1, w, HOME_GRID.columns);
  const height = whole(1, h, HOME_GRID.cardRows);

  return {
    x: whole(0, x, HOME_GRID.columns - width),
    y: whole(0, y, HOME_GRID.rows - height),
    w: width,
    h: height,
  };
};

export const overlaps = (a: HomeBox, b: HomeBox) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export const overlappingHomeCards = (cards: readonly PlacedHomeCard[]) =>
  new Set(
    cards.flatMap((card) =>
      cards.some((other) => other.id !== card.id && overlaps(card, other)) ? [card.id] : [],
    ),
  );

const atOrAfter = (spot: Spot, from: Spot) =>
  spot.y > from.y || (spot.y === from.y && spot.x >= from.x);

const scan = (cards: readonly HomeBox[], { w, h }: Size, from: Spot) => {
  for (let y = from.y; y + h <= HOME_GRID.rows; y++)
    for (let x = y === from.y ? from.x : 0; x + w <= HOME_GRID.columns; x++)
      if (!cards.some((card) => overlaps(card, { x, y, w, h }))) return { x, y };

  return undefined;
};

export const findSpot = (cards: readonly HomeBox[], size: Size, from: Spot = { x: 0, y: 0 }) => {
  const fits = {
    w: whole(1, size.w, HOME_GRID.columns),
    h: whole(1, size.h, HOME_GRID.cardRows),
  };

  return (
    scan(cards, fits, from) ??
    scan(cards, fits, { x: 0, y: 0 }) ?? { x: 0, y: HOME_GRID.rows - fits.h }
  );
};

export const inReadingOrder = <Card extends HomeBox>(cards: readonly Card[]) =>
  cards.toSorted((a, b) => a.y - b.y || a.x - b.x);

// A card saved before the grid: its columns of three as four cells each, at its medium height.
const packedSize = (card: StoredHomeCard): Size => ({
  w: (card.width ?? 1) * (HOME_GRID.columns / HOME_COLUMNS),
  h: homeCardPresets(card).medium.h,
});

export const placeHomeCards = <Card extends StoredHomeCard>(
  cards: readonly Card[],
): PlacedHomeCard<Card>[] => {
  const boxes = cards.map((card) => {
    const box = homeBoxOf(card);

    return box && clampHomeBox(box);
  });

  const taken = boxes.filter((box) => box !== undefined);
  let row = { x: 0, top: 0, bottom: 0 };

  return cards.map((card, index) => {
    const boxed = boxes[index];

    if (boxed) return { ...card, ...boxed };

    const size = packedSize(card);

    if (row.x + size.w > HOME_GRID.columns) row = { x: 0, top: row.bottom, bottom: row.bottom };

    const wanted = { x: row.x, y: row.top, ...size };

    const spot = taken.some((box) => overlaps(box, wanted))
      ? findSpot(taken, size, { x: 0, y: row.top })
      : wanted;

    const box = { ...size, x: spot.x, y: spot.y };

    row =
      spot.y === row.top
        ? { ...row, x: spot.x + size.w, bottom: Math.max(row.bottom, spot.y + size.h) }
        : { x: spot.x + size.w, top: spot.y, bottom: spot.y + size.h };

    taken.push(box);

    return { ...card, ...box };
  });
};

export const phoneOrder = <Card extends StoredHomeCard>(cards: readonly Card[]) =>
  inReadingOrder(placeHomeCards(cards));

export const phoneHeight = (card: PlacedHomeCard) =>
  Math.min(card.h, homeCardPresets(card).medium.h);

export const moveInReadingOrder = <Card extends StoredHomeCard>(
  cards: readonly Card[],
  id: string,
  toIndex: number,
): PlacedHomeCard<Card>[] => {
  const order = phoneOrder(cards);
  const from = order.findIndex((card) => card.id === id);
  const to = whole(0, toIndex, order.length - 1);
  const moving = order[from];
  const moved = moving && from !== to ? order.toSpliced(from, 1).toSpliced(to, 0, moving) : order;
  const placed: PlacedHomeCard<Card>[] = [];
  let cursor: Spot = { x: 0, y: 0 };

  for (const card of moved) {
    const own =
      (card !== moving || from === to) &&
      atOrAfter(card, cursor) &&
      !placed.some((other) => overlaps(other, card));

    const spot = own ? card : findSpot(placed, card, cursor);

    placed.push({ ...card, x: spot.x, y: spot.y });
    cursor = { x: spot.x + 1, y: spot.y };
  }

  return placed;
};
