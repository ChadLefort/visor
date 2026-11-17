import { useNavigate, useSearch } from '@tanstack/react-router';
import type { HomeCard } from '@visor/shared/home-cards';
import type { FC } from 'react';
import * as z from 'zod/mini';

import { useDashboard } from '@/web/data/dashboard';
import { hiddenBy, useHomeCards } from '@/web/home/home-layout';
import { useFrameWidth } from '@/web/settings/useFrameWidth';
import { useViewsOff } from '@/web/views/useViews';

import { useCardSources } from './card-sources';
import { type CardChanges } from './CardSettings';
import { CustomizeHomeSearchSchema } from './customize-search';
import { DesktopEditor } from './DesktopEditor';
import {
  isDefault,
  type PlacedCard,
  placedCards,
  showCard,
  showSystem,
  sizeCard,
} from './home-edit';
import { useKeepFocus } from './keep-focus';
import { PhoneEditor } from './PhoneEditor';
import { TopBar } from './TopBar';
import { cardName, useHomeEdits } from './use-home-edits';

/** Narrower than this, the grid can't be shown at a size to work on, so the phone's list shows. */
const PHONE_BELOW = 720;

// The picked card, kept in the address so a reload keeps it; one Home no longer has is none.
const usePicked = (cards: readonly HomeCard[]) => {
  // Loose, since the Settings fixture mounts the page at the same path outside the app's routes.
  const search = z.parse(CustomizeHomeSearchSchema, useSearch({ strict: false }));
  const navigate = useNavigate({ from: '/settings/home' });
  const picked = cards.find((card) => card.id === search.card)?.id;

  const pick = (card: string | undefined) => {
    if (card !== search.card)
      void navigate({ search: (previous) => ({ ...previous, card }), replace: true });
  };

  return { picked, pick };
};

/** Everything the desktop and phone editors share: the cards, what they read and each change. */
const useEditor = () => {
  const cards = useHomeCards();
  const placed = placedCards(cards);
  const off = useViewsOff();
  const dashboard = useDashboard().data;
  const sources = useCardSources(dashboard, cards);
  const { picked, pick } = usePicked(placed);
  const keep = useKeepFocus(placed.map((card) => card.id).join('\n'));
  const edits = useHomeEdits(cards, { pick, keep, newCard: sources.newCard });

  const changesTo = (card: PlacedCard): CardChanges => ({
    size: (preset) => edits.save(sizeCard(cards, card.id, preset)),
    shows: (shows) => edits.save(showCard(cards, card.id, shows)),
    system: (system) => edits.save(showSystem(cards, card.id, system)),
    remove: () => edits.remove(card.id),
  });

  return {
    cards: placed,
    isDefault: isDefault(cards),
    picked,
    pick,
    edits,
    sources,
    dashboard,
    hiddenBy: (card: HomeCard) => hiddenBy(card, off),
    name: (card: HomeCard) => cardName(card, sources.systems),
    changesTo,
  };
};

export type Editor = ReturnType<typeof useEditor>;

/**
 * Customize Home once its settings are read: the grid with the library and the picked card's
 * panel when there's room for it, else the phone's list of cards in reading order.
 */
export const HomeEditor: FC = () => {
  const editor = useEditor();
  const [width, measure] = useFrameWidth();
  // From the page's width, not the device; unmeasured, as without layout, the grid.
  const phone = width > 0 && width < PHONE_BELOW;

  return (
    <div ref={measure} className="se-page hb-page">
      <TopBar {...(editor.isDefault ? {} : { onReset: editor.edits.reset })} />
      {phone ? <PhoneEditor editor={editor} /> : <DesktopEditor editor={editor} />}
    </div>
  );
};
