import { type HomeCard, type HomeCardKind, HomeCardKindSchema } from '@visor/shared/home-cards';
import { toast } from '@visor/ui/toast';
import * as z from 'zod/mini';

import { HOME_CARD_INFO } from '@/web/home/home-card-kinds';
import { useSettingChanges } from '@/web/settings/setting-changes';

import {
  addCard,
  isDefault,
  type NewCard,
  type PlacedCard,
  placedCards,
  removeCard,
  reorderCard,
  restoreCard,
  sameCards,
} from './home-edit';

/** A card's name in a sentence: its kind's title, as the library names it. */
const cardTitle = (card: Pick<HomeCard, 'kind'>) => HOME_CARD_INFO[card.kind].title;

const SHOWS_WORDS = { now: 'now', hourly: 'hours', daily: 'days' } as const;

/** A card's name with what it shows: a weather card's span, or a server card's system. */
export const cardName = (card: HomeCard, systems: readonly { id: string; name: string }[]) => {
  if (card.kind === 'weather') return `Weather, ${SHOWS_WORDS[card.shows ?? 'now']}`;

  if (card.kind !== 'server') return cardTitle(card);

  const system = card.system
    ? systems.find((item) => item.id === card.system)?.name
    : systems[0]?.name;

  return system ? `Server, ${system}` : 'Server';
};

type EditOptions = {
  pick: (id: string | undefined) => void;
  /** Where focus goes once a change shows: the card by its id, or the one at an index. */
  keep: (focus: { id: string } | { index: number }) => void;
  /** A new card of a kind, with the system a server card starts on. */
  newCard: (kind: HomeCardKind) => NewCard;
};

/**
 * Each change to Home's cards, saved at once through Settings' changes and only when it changes
 * something, so an untouched Home keeps following the default. Every save is the whole layout,
 * boxed and in reading order. Removing, reordering and Reset offer Undo, which puts back the cards
 * as they were, or the default Home followed.
 */
export const useHomeEdits = (cards: readonly HomeCard[], { pick, keep, newCard }: EditOptions) => {
  const changes = useSettingChanges();
  const before = isDefault(cards) ? undefined : [...cards];

  const save = (next: readonly HomeCard[], failed = "save Home's cards") => {
    if (sameCards(next, placedCards(cards))) return false;

    changes.set('homeCards', [...next], failed);

    return true;
  };

  const undoable = (next: readonly HomeCard[], text: string) => {
    if (save(next))
      toast.show(text, {
        action: {
          label: 'Undo',
          onPress: () => changes.set('homeCards', before, "put Home's cards back"),
        },
      });
  };

  // A card of a kind from the library, at a cell it was dropped on or the first free spot.
  const add = (kind: HomeCardKind, cell?: { x: number; y: number }) => {
    const added = addCard(cards, newCard(kind), cell);

    if (!added) return void toast.info('Home holds 24 cards. Remove one to add another.');

    keep({ id: added.card.id });
    save(added.cards, `add ${cardTitle(added.card)}`);
    pick(added.card.id);
  };

  return {
    save,
    add,
    /** A card's kind as a drag from the library carries it, dropped on a cell. */
    drop: (text: string, cell: { x: number; y: number }) => {
      const kind = z.safeParse(HomeCardKindSchema, text);

      if (kind.success) add(kind.data, cell);
    },
    remove: (id: string) => {
      const index = placedCards(cards).findIndex((card) => card.id === id);
      const card = cards.find((item) => item.id === id);

      keep({ index });
      pick(undefined);

      if (card) undoable(removeCard(cards, id), `Removed ${cardTitle(card)} from Home.`);
    },
    restore: (card: PlacedCard) => {
      const next = restoreCard(cards, card);

      if (next) save(next, `put ${cardTitle(card)} back`);
    },
    reorder: (id: string, index: number) => {
      const card = cards.find((item) => item.id === id);

      if (card) undoable(reorderCard(cards, id, index), `Moved ${cardTitle(card)}.`);
    },
    reset: () => {
      pick(undefined);

      if (!before) return;

      changes.set('homeCards', undefined, 'reset Home');
      toast.show('Home is back to its first cards.', {
        action: {
          label: 'Undo',
          onPress: () => changes.set('homeCards', before, "put Home's cards back"),
        },
      });
    },
  };
};
