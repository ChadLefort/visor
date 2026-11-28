import { type HomeCard, type HomeCardKind, HomeCardKindSchema } from '@visor/shared/home-cards';
import { toast } from '@visor/ui/toast';
import { useEffect, useRef, useState } from 'react';
import * as z from 'zod/mini';

import { HOME_CARD_INFO } from '~/web/home/home-card-kinds';
import { useSettingChanges } from '~/web/settings/setting-changes';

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
import { useKeepFocus } from './keep-focus';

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

const FULL = 'Home holds 24 cards. Remove one to add another.';

/** How long the keys rest before their steps save, so a held arrow saves once. */
const KEY_SAVE_MS = 600;

/**
 * The cards as edited here, ahead of the saved ones until those catch up, so each edit starts from
 * the one before it however soon it comes. A save shows only a moment later, and a key pressed in
 * that moment would otherwise start from the cards before it.
 */
const useAheadCards = (cards: readonly HomeCard[]) => {
  const saved = placedCards(cards);
  const [ahead, setAhead] = useState<PlacedCard[]>();

  // Once the saved cards are these, they lead again.
  if (ahead && sameCards(ahead, saved)) setAhead(undefined);

  return { saved, shown: ahead ?? saved, setAhead };
};

// Arrow key steps: shown at once, saved together once the keys rest, or at once on `flush`.
const useBatchedSave = (save: (next: readonly HomeCard[]) => void) => {
  const waiting = useRef<{ timer: ReturnType<typeof setTimeout>; cards: PlacedCard[] }>(undefined);

  const flush = () => {
    const batch = waiting.current;

    waiting.current = undefined;

    if (!batch) return;

    clearTimeout(batch.timer);
    save(batch.cards);
  };

  const later = (next: PlacedCard[]) => {
    if (waiting.current) clearTimeout(waiting.current.timer);

    waiting.current = { cards: next, timer: setTimeout(flush, KEY_SAVE_MS) };
  };

  const saveRef = useRef(save);

  useEffect(() => {
    saveRef.current = save;
  });

  // Leaving the page saves what the keys left.
  useEffect(
    () => () => {
      const batch = waiting.current;

      if (batch) {
        clearTimeout(batch.timer);
        saveRef.current(batch.cards);
      }
    },
    [],
  );

  // A save of its own carries the steps too, so they're dropped here.
  const cancel = () => {
    clearTimeout(waiting.current?.timer);
    waiting.current = undefined;
  };

  return { flush, later, cancel };
};

type EditOptions = {
  pick: (id: string | undefined) => void;
  /** A new card of a kind, with the system a server card starts on. */
  newCard: (kind: HomeCardKind) => NewCard;
};

const useHomeSave = (cards: readonly HomeCard[]) => {
  const changes = useSettingChanges();
  const { saved, shown, setAhead } = useAheadCards(cards);
  const before = isDefault(cards) ? undefined : [...cards];

  const send = (next: readonly HomeCard[], failed = "save Home's cards") => {
    if (!sameCards(next, saved)) changes.set('homeCards', [...next], failed);
  };

  const batch = useBatchedSave(send);

  const offerUndo = (text: string) =>
    toast.show(text, {
      action: {
        label: 'Undo',
        onPress: () => changes.set('homeCards', before, "put Home's cards back"),
      },
    });

  const save = (next: PlacedCard[], failed?: string) => {
    if (sameCards(next, shown)) return false;

    batch.cancel();
    setAhead(next);
    send(next, failed);

    return true;
  };

  const undoable = (next: PlacedCard[], text: string) => {
    if (save(next)) offerUndo(text);
  };

  const defer = (next: PlacedCard[]) => {
    if (sameCards(next, shown)) return false;

    setAhead(next);
    batch.later(next);

    return true;
  };

  const resetSaved = () => {
    batch.cancel();

    if (!before) return;

    changes.set('homeCards', undefined, 'reset Home');
    offerUndo('Home is back to its first cards.');
  };

  return { shown, save, undoable, defer, resetSaved, flush: batch.flush };
};

/**
 * Each change to Home's cards, saved through Settings' changes and only when it changes something,
 * so an untouched Home keeps following the default. Every save is the whole layout, boxed and in
 * reading order. Arrow keys save once they rest. Removing, reordering and Reset offer Undo, which
 * puts back the cards as they were, or the default Home followed.
 */
export const useHomeEdits = (cards: readonly HomeCard[], { pick, newCard }: EditOptions) => {
  const { shown, save, undoable, defer, resetSaved, flush } = useHomeSave(cards);
  const keep = useKeepFocus(shown.map((card) => card.id).join('\n'));

  // A card of a kind from the library, at a cell it was dropped on or the first free spot.
  const add = (kind: HomeCardKind, cell?: { x: number; y: number }) => {
    const added = addCard(shown, newCard(kind), cell);

    if (!added) return void toast.info(FULL);

    keep({ id: added.card.id });
    save(added.cards, `add ${cardTitle(added.card)}`);
    pick(added.card.id);
  };

  return {
    /** The cards as they stand here, boxed and in reading order. */
    cards: shown,
    save,
    add,
    /** A card moved or resized by a key: shown at once, saved once the keys rest. */
    step: (id: string, next: PlacedCard[]) => {
      if (defer(next)) keep({ id });
    },
    /** Saves what the keys left now, as when focus or the pick moves on. */
    flush,
    /** A card's kind as a drag from the library carries it, dropped on a cell. */
    drop: (text: string, cell: { x: number; y: number }) => {
      const kind = z.safeParse(HomeCardKindSchema, text);

      if (kind.success) add(kind.data, cell);
    },
    remove: (id: string) => {
      const card = shown.find((item) => item.id === id);

      keep({ index: shown.findIndex((item) => item.id === id) });
      pick(undefined);

      if (card) undoable(removeCard(shown, id), `Removed ${cardTitle(card)} from Home.`);
    },
    /** A card turned back on, or a word that Home is full. */
    restore: (card: PlacedCard) => {
      const next = restoreCard(shown, card);

      if (!next) return void toast.info(FULL);

      save(next, `put ${cardTitle(card)} back`);
    },
    reorder: (id: string, index: number) => {
      const card = shown.find((item) => item.id === id);

      if (card) undoable(reorderCard(shown, id, index), `Moved ${cardTitle(card)}.`);
    },
    reset: () => {
      pick(undefined);
      resetSaved();
    },
  };
};
