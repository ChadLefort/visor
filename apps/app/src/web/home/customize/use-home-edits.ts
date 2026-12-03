import { HomeCardKindSchema } from '@visor/shared/home/home-cards';
import type { HomeCard, HomeCardKind } from '@visor/shared/home/home-cards';
import { toast } from '@visor/ui/toasts/toast';
import { useEffect, useRef, useState } from 'react';
import * as z from 'zod/mini';

import { HOME_CARD_INFO } from '~/web/home/home-card-kinds';
import { useSettingChanges } from '~/web/settings/setting-changes';

import {
  addCard,
  isDefault,
  placedCards,
  removeCard,
  reorderCard,
  restoreCard,
  sameCards,
} from './home-edit';
import type { NewCard, PlacedCard } from './home-edit';
import { useKeepFocus } from './keep-focus';

const cardTitle = (card: Pick<HomeCard, 'kind'>) => HOME_CARD_INFO[card.kind].title;

const SHOWS_WORDS = { now: 'now', hourly: 'hours', daily: 'days' } as const;

export const cardName = (card: HomeCard, systems: readonly { id: string; name: string }[]) => {
  if (card.kind === 'weather') return `Weather, ${SHOWS_WORDS[card.shows ?? 'now']}`;

  if (card.kind !== 'server') return cardTitle(card);

  const system = card.system
    ? systems.find((item) => item.id === card.system)?.name
    : systems[0]?.name;

  return system ? `Server, ${system}` : 'Server';
};

const FULL = 'Home holds 24 cards. Remove one to add another.';

const KEY_SAVE_MS = 600;

/**
 * The cards as edited here, ahead of the saved ones until those catch up, so each edit starts from
 * the one before it however soon it comes. A save shows only a moment later, and a key pressed in
 * that moment would otherwise start from the cards before it.
 */
const useAheadCards = (cards: readonly HomeCard[]) => {
  const saved = placedCards(cards);
  const [ahead, setAhead] = useState<PlacedCard[]>();

  if (ahead && sameCards(ahead, saved)) setAhead(undefined);

  return { saved, shown: ahead ?? saved, setAhead };
};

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

  const cancel = () => {
    clearTimeout(waiting.current?.timer);
    waiting.current = undefined;
  };

  return { flush, later, cancel };
};

type EditOptions = {
  pick: (id: string | undefined) => void;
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

export const useHomeEdits = (cards: readonly HomeCard[], { pick, newCard }: EditOptions) => {
  const { shown, save, undoable, defer, resetSaved, flush } = useHomeSave(cards);
  const keep = useKeepFocus(shown.map((card) => card.id).join('\n'));

  const add = (kind: HomeCardKind, cell?: { x: number; y: number }) => {
    const added = addCard(shown, newCard(kind), cell);

    if (!added) return void toast.info(FULL);

    keep({ id: added.card.id });
    save(added.cards, `add ${cardTitle(added.card)}`);
    pick(added.card.id);
  };

  return {
    cards: shown,
    save,
    add,
    step: (id: string, next: PlacedCard[]) => {
      if (defer(next)) keep({ id });
    },
    flush,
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
