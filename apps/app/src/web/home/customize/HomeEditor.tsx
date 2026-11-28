import { useNavigate, useSearch } from '@tanstack/react-router';
import type { HomeCard } from '@visor/shared/home-cards';
import { type FC, useSyncExternalStore } from 'react';
import * as z from 'zod/mini';

import { useDashboard } from '~/web/data/dashboard';
import { hiddenBy, useHomeCards } from '~/web/home/home-layout';
import { useViewsOff } from '~/web/views/useViews';

import { useCardSources } from './card-sources';
import { type CardChanges } from './CardSettings';
import { CustomizeHomeSearchSchema } from './customize-search';
import { DesktopEditor } from './DesktopEditor';
import { isDefault, type PlacedCard, showCard, showSystem, sizeCard } from './home-edit';
import { PhoneEditor } from './PhoneEditor';
import { TopBar } from './TopBar';
import { cardName, useHomeEdits } from './use-home-edits';

/**
 * Narrower than this, the grid can't be shown at a size to work on, so the phone's list shows. The
 * page fills the window, so the window's width is the page's: read before the first render, so a
 * phone never loads the grid's code, and from the width alone, not the kind of device.
 */
const PHONE_WIDTH = '(max-width: 719px)';

const subscribeWidth = (listener: () => void) => {
  const query = window.matchMedia(PHONE_WIDTH);

  query.addEventListener('change', listener);

  return () => query.removeEventListener('change', listener);
};

const usePhoneWidth = () =>
  useSyncExternalStore(
    subscribeWidth,
    () => window.matchMedia(PHONE_WIDTH).matches,
    () => false,
  );

// The picked card's id, kept in the address so a reload keeps it.
const usePicked = () => {
  // Loose, since the Settings fixture mounts the page at the same path outside the app's routes.
  const search = z.parse(CustomizeHomeSearchSchema, useSearch({ strict: false }));
  const navigate = useNavigate({ from: '/settings/home' });

  const pick = (card: string | undefined) => {
    if (card !== search.card)
      void navigate({ search: (previous) => ({ ...previous, card }), replace: true });
  };

  return { wanted: search.card, pick };
};

/** Everything the desktop and phone editors share: the cards, what they read and each change. */
const useEditor = () => {
  const saved = useHomeCards();
  const off = useViewsOff();
  const dashboard = useDashboard().data;
  const sources = useCardSources(dashboard, saved);
  const { wanted, pick: setPicked } = usePicked();
  const edits = useHomeEdits(saved, { pick: setPicked, newCard: sources.newCard });
  const { cards } = edits;
  // One Home no longer has is none.
  const picked = cards.find((card) => card.id === wanted)?.id;

  const changesTo = (card: PlacedCard): CardChanges => ({
    size: (preset) => edits.save(sizeCard(cards, card.id, preset)),
    shows: (shows) => edits.save(showCard(cards, card.id, shows)),
    system: (system) => edits.save(showSystem(cards, card.id, system)),
    remove: () => edits.remove(card.id),
  });

  // Picking another card saves what the keys left on the last one.
  const pick = (id: string | undefined) => {
    if (id !== picked) edits.flush();

    setPicked(id);
  };

  return {
    cards,
    isDefault: isDefault(saved),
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
  const phone = usePhoneWidth();

  return (
    <div className="se-page hb-page">
      <TopBar {...(editor.isDefault ? {} : { onReset: editor.edits.reset })} />
      {phone ? <PhoneEditor editor={editor} /> : <DesktopEditor editor={editor} />}
    </div>
  );
};
