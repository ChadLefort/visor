import {
  HOME_COLUMNS,
  type HomeCard,
  type HomeCardKind,
  type HomeCardWidth,
  homeCardWidth,
} from '@visor/shared/home-cards';

/** What a card dragged from the list or the preview carries: its kind. */
export const HOME_CARD_DRAG = 'application/x-visor-home-card';

/**
 * Where a dragged card lands: beside a card, or at the end when it's none. `across` is a card as
 * wide as the grid, which a card lands above or below.
 */
export type DropSpot = { id: string; side: 'before' | 'after'; across?: boolean } | undefined;

type Box = { id: string; left: number; top: number; right: number; bottom: number };

/** A card at `width`; one column is the default, so it's left unsaved. */
const sized = ({ width: _width, ...card }: HomeCard, width: HomeCardWidth): HomeCard =>
  width === 1 ? card : { ...card, width };

/**
 * Puts a card of `kind` at `spot`, moving it there when Home has one, else adding it, one column
 * wide, at the end when there's no spot.
 */
export const placeCard = (cards: readonly HomeCard[], kind: HomeCardKind, spot?: DropSpot) => {
  const existing = cards.find((card) => card.kind === kind);
  const card = existing ?? { id: kind, kind };

  if (spot?.id === card.id) return [...cards];

  const rest = cards.filter((item) => item !== existing);
  const at = rest.findIndex((item) => item.id === spot?.id);

  if (!spot || at < 0) return [...rest, card];

  return rest.toSpliced(spot.side === 'before' ? at : at + 1, 0, card);
};

/** Moves a card one place earlier or later in Home's order, staying put at either end. */
export const moveCard = (cards: readonly HomeCard[], id: string, by: -1 | 1) => {
  const at = cards.findIndex((card) => card.id === id);
  const to = at + by;
  const card = cards[at];

  if (!card || to < 0 || to >= cards.length) return [...cards];

  return cards.toSpliced(at, 1).toSpliced(to, 0, card);
};

const WIDTHS = [1, 2, 3] as const satisfies readonly HomeCardWidth[];

/** Makes a card a column wider or narrower, from one column to all of them. */
export const resizeCard = (cards: readonly HomeCard[], id: string, by: -1 | 1) =>
  cards.map((card) => {
    const width = WIDTHS[Math.min(Math.max(homeCardWidth(card) + by, 1), HOME_COLUMNS) - 1] ?? 1;

    return card.id === id ? sized(card, width) : card;
  });

/** Sets a card's width. */
export const widenCard = (cards: readonly HomeCard[], id: string, width: HomeCardWidth) =>
  cards.map((card) => (card.id === id ? sized(card, width) : card));

// How far a point is from a box along one side: 0 inside it.
const apart = (point: number, start: number, end: number) =>
  Math.max(start - point, point - end, 0);

/**
 * Where a drop at `point` lands among the cards' boxes: beside the nearest card on the nearest row,
 * on the side of its middle the point is. A card as wide as the grid, as every card is stacked on a
 * phone, goes by its top and bottom halves instead.
 */
export const dropSpot = (
  boxes: readonly Box[],
  point: { x: number; y: number },
  width: number,
): DropSpot => {
  const row = Math.min(...boxes.map((box) => apart(point.y, box.top, box.bottom)));

  const nearest = boxes
    .filter((box) => apart(point.y, box.top, box.bottom) === row)
    .toSorted((a, b) => apart(point.x, a.left, a.right) - apart(point.x, b.left, b.right))[0];

  if (!nearest) return undefined;

  const across = nearest.right - nearest.left >= width - 1;

  const before = across
    ? point.y < (nearest.top + nearest.bottom) / 2
    : point.x < (nearest.left + nearest.right) / 2;

  return { id: nearest.id, side: before ? 'before' : 'after', ...(across ? { across } : {}) };
};
