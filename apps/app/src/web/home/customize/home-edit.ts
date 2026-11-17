import {
  DEFAULT_HOME_CARDS,
  HOME_CARDS_MAX,
  HOME_GRID,
  type HomeCard,
  type HomeCardKind,
  type HomeWeatherShows,
} from '@visor/shared/home-cards';
import {
  clampHomeBox,
  findSpot,
  type HomeBox,
  type HomeCardPreset,
  homeCardPresets,
  inReadingOrder,
  moveInReadingOrder,
  overlaps,
  type PlacedHomeCard,
  placeHomeCards,
} from '@visor/shared/home-grid';

/** What a card dragged from the library carries: its kind. */
export const HOME_CARD_DRAG = 'application/x-visor-home-card';

export type PlacedCard = PlacedHomeCard<HomeCard>;

/**
 * Every card with a box, in reading order: what each edit starts from and what it saves, so the
 * first edit of a layout saved without boxes writes them all and Home stops packing it.
 */
export const placedCards = (cards: readonly HomeCard[]): PlacedCard[] =>
  inReadingOrder(placeHomeCards(cards));

export const sameCards = (one: readonly HomeCard[], other: readonly HomeCard[]) =>
  JSON.stringify(one) === JSON.stringify(other);

export const isDefault = (cards: readonly HomeCard[]) => sameCards(cards, DEFAULT_HOME_CARDS);

// A box in whole cells inside the grid, keeping the card's other fields.
const clamped = (card: PlacedCard): PlacedCard => ({ ...card, ...clampHomeBox(card) });

// The first free spot straight down from where a card is, else the first free spot anywhere.
const pushedDown = (taken: readonly HomeBox[], card: HomeBox) => {
  for (let y = card.y; y + card.h <= HOME_GRID.rows; y++)
    if (!taken.some((other) => overlaps(other, { ...card, y }))) return { x: card.x, y };

  return findSpot(taken, card);
};

/**
 * The cards with `fixed` where it was put: it keeps its box, and each other card, in reading order,
 * keeps its own when it's free and otherwise moves straight down to the first free row. Nothing
 * overlaps, and the list comes back in reading order.
 */
export const settle = (cards: readonly PlacedCard[], fixed: PlacedCard): PlacedCard[] => {
  const kept: PlacedCard[] = [fixed];

  for (const card of inReadingOrder(cards))
    if (card.id !== fixed.id) kept.push({ ...card, ...pushedDown(kept, card) });

  return inReadingOrder(kept);
};

/** One card moved or resized to `card`'s box, the others pushed out of its way. */
export const withBox = (cards: readonly HomeCard[], card: PlacedCard) =>
  settle(placedCards(cards), clamped(card));

/** Which preset a card's size is, if it's one. */
export const presetOf = (card: PlacedCard): HomeCardPreset | undefined => {
  const presets = homeCardPresets(card);

  return (['small', 'medium', 'large'] as const).find(
    (preset) => presets[preset].w === card.w && presets[preset].h === card.h,
  );
};

/** A card made one of its preset sizes, from its top left. */
export const sizeCard = (cards: readonly HomeCard[], id: string, preset: HomeCardPreset) => {
  const card = placedCards(cards).find((item) => item.id === id);

  return card ? withBox(cards, { ...card, ...homeCardPresets(card)[preset] }) : placedCards(cards);
};

/**
 * What a weather card shows. A card at one of its sizes takes the same size of the new one, since
 * the hours and the days need more room than the weather now; a size of its own stays.
 */
export const showCard = (cards: readonly HomeCard[], id: string, shows: HomeWeatherShows) => {
  const card = placedCards(cards).find((item) => item.id === id);

  if (!card) return placedCards(cards);

  const preset = presetOf(card);
  const next = { ...card, shows };

  return withBox(cards, preset ? { ...next, ...homeCardPresets(next)[preset] } : next);
};

/** Which Beszel system a server card shows; none is the first Beszel lists. */
export const showSystem = (cards: readonly HomeCard[], id: string, system: string | undefined) =>
  placedCards(cards).map((card) => {
    if (card.id !== id) return card;

    const { system: _system, ...rest } = card;

    return system ? { ...rest, system } : rest;
  });

export const removeCard = (cards: readonly HomeCard[], id: string) =>
  placedCards(cards).filter((card) => card.id !== id);

/** Moves a card to `index` in reading order, as a phone reorders, repacking the grid to follow. */
export const reorderCard = (cards: readonly HomeCard[], id: string, index: number) =>
  inReadingOrder(moveInReadingOrder(cards, id, index));

// An id no card has yet, from its kind: `server`, then `server-2`.
const freshId = (cards: readonly HomeCard[], kind: HomeCardKind) => {
  const taken = new Set(cards.map((card) => card.id));
  let number = 2;

  if (!taken.has(kind)) return kind;

  while (taken.has(`${kind}-${number}`)) number++;

  return `${kind}-${number}`;
};

export type NewCard = { kind: HomeCardKind; system?: string | undefined };

/**
 * A new card at its medium size: with its top left on `cell`, pushing the cards there down, or
 * else in the first free spot. Undefined when Home has as many cards as it holds.
 */
export const addCard = (
  cards: readonly HomeCard[],
  { kind, system }: NewCard,
  cell?: { x: number; y: number },
) => {
  if (cards.length >= HOME_CARDS_MAX) return undefined;

  const placed = placedCards(cards);
  const size = homeCardPresets({ kind }).medium;

  const card: PlacedCard = {
    id: freshId(cards, kind),
    kind,
    ...(system ? { system } : {}),
    ...(cell ? cell : findSpot(placed, size)),
    ...size,
  };

  return { card, cards: cell ? settle(placed, clamped(card)) : inReadingOrder([...placed, card]) };
};

/**
 * A card turned back on: in its old box when that's free, else the first free spot after it, so
 * the cards around it stay where they are.
 */
export const restoreCard = (cards: readonly HomeCard[], card: PlacedCard) => {
  if (cards.length >= HOME_CARDS_MAX || cards.some((item) => item.id === card.id)) return undefined;

  const placed = placedCards(cards);

  return inReadingOrder([...placed, { ...card, ...findSpot(placed, card, card) }]);
};

/**
 * The system a new server card shows: unset, the first Beszel lists, for the first server card,
 * and after that the first system no card shows yet.
 */
export const nextSystem = (cards: readonly HomeCard[], systems: readonly { id: string }[]) => {
  const shown = cards.filter((card) => card.kind === 'server');

  if (!shown.length) return undefined;

  const first = systems[0]?.id;
  const ids = new Set(shown.map((card) => card.system ?? first));

  return systems.find((system) => !ids.has(system.id))?.id;
};
