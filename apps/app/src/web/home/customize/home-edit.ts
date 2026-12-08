import { overlaps } from '@visor/shared/grid/grid';
import { DEFAULT_HOME_CARDS, HOME_CARDS_MAX, HOME_GRID } from '@visor/shared/home/home-cards';
import type { HomeCard, HomeCardKind, HomeWeatherShows } from '@visor/shared/home/home-cards';
import {
  clampHomeBox,
  findSpot,
  homeCardPresets,
  inReadingOrder,
  moveInReadingOrder,
  placeHomeCards,
} from '@visor/shared/home/home-grid';
import type { HomeBox, HomeCardPreset, PlacedHomeCard } from '@visor/shared/home/home-grid';

export const HOME_CARD_DRAG = 'application/x-visor-home-card';

export type PlacedCard = PlacedHomeCard;

/**
 * Every card with a box, in reading order: what each edit starts from and what it saves, so the
 * first edit of a layout saved without boxes writes them all and Home stops packing it.
 */
export const placedCards = (cards: readonly HomeCard[]): PlacedCard[] =>
  inReadingOrder(placeHomeCards(cards));

export const sameCards = (one: readonly HomeCard[], other: readonly HomeCard[]) =>
  JSON.stringify(one) === JSON.stringify(other);

export const isDefault = (cards: readonly HomeCard[]) => sameCards(cards, DEFAULT_HOME_CARDS);

const clamped = (card: PlacedCard): PlacedCard => ({ ...card, ...clampHomeBox(card) });

const pushedDown = (taken: readonly HomeBox[], card: HomeBox) => {
  for (let y = card.y; y + card.h <= HOME_GRID.rows; y++) {
    if (!taken.some((other) => overlaps(other, { ...card, y }))) return { x: card.x, y };
  }

  return findSpot(taken, card);
};

export const settle = (cards: readonly PlacedCard[], fixed: PlacedCard): PlacedCard[] => {
  const kept: PlacedCard[] = [fixed];

  for (const card of inReadingOrder(cards)) {
    if (card.id !== fixed.id) kept.push({ ...card, ...pushedDown(kept, card) });
  }

  return inReadingOrder(kept);
};

export const withBox = (cards: readonly HomeCard[], card: PlacedCard) =>
  settle(placedCards(cards), clamped(card));

export const presetOf = (card: PlacedCard): HomeCardPreset | undefined => {
  const presets = homeCardPresets(card);

  return (['small', 'medium', 'large'] as const).find(
    (preset) => presets[preset].w === card.w && presets[preset].h === card.h,
  );
};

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

export const showSystem = (cards: readonly HomeCard[], id: string, system: string | undefined) =>
  placedCards(cards).map((card) => {
    if (card.id !== id) return card;

    const { system: _system, ...rest } = card;

    return system ? { ...rest, system } : rest;
  });

export const removeCard = (cards: readonly HomeCard[], id: string) =>
  placedCards(cards).filter((card) => card.id !== id);

export const reorderCard = (cards: readonly HomeCard[], id: string, index: number) =>
  inReadingOrder(moveInReadingOrder(cards, id, index));

const freshId = (cards: readonly HomeCard[], kind: HomeCardKind) => {
  const taken = new Set(cards.map((card) => card.id));
  let number = 2;

  if (!taken.has(kind)) return kind;

  while (taken.has(`${kind}-${number}`)) number++;

  return `${kind}-${number}`;
};

export type NewCard = { kind: HomeCardKind; system?: string | undefined };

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

export const restoreCard = (cards: readonly HomeCard[], card: PlacedCard) => {
  if (cards.length >= HOME_CARDS_MAX || cards.some((item) => item.id === card.id)) return undefined;

  const placed = placedCards(cards);

  return inReadingOrder([...placed, { ...card, ...findSpot(placed, card, card) }]);
};

export const nextSystem = (cards: readonly HomeCard[], systems: readonly { id: string }[]) => {
  const shown = cards.filter((card) => card.kind === 'server');

  if (!shown.length) return undefined;

  const first = systems[0]?.id;
  const ids = new Set(shown.map((card) => card.system ?? first));

  return systems.find((system) => !ids.has(system.id))?.id;
};
