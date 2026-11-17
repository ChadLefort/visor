import {
  type HomeCard,
  type HomeCardKind,
  homeCardsOf,
  storedHomeCards,
} from '@visor/shared/home-cards';
import { type ViewId, viewOn } from '@visor/shared/views';

import { useDashboardPart } from '@/web/data/dashboard';
import { showSetting, usePendingSettings } from '@/web/settings/setting-changes';
import { useSettings } from '@/web/settings/useSettings';
import { useViewsOff } from '@/web/views/useViews';

/** The views a card steps aside with while they're off in Settings, Sidebar. */
const HOME_CARD_VIEWS: Partial<Record<HomeCardKind, ViewId>> = {
  today: 'calendar',
  todos: 'todos',
};

/** The view turned off that hides `card` from Home, if one does. */
export const hiddenBy = (card: HomeCard, off: readonly ViewId[]) => {
  const view = HOME_CARD_VIEWS[card.kind];

  return view && !viewOn(view, off) ? view : undefined;
};

// Home's cards as the dashboard has them, or until it lands, as the settings the app opened with
// say. It only reads them: the startup gate has.
const useSavedHomeCards = () => {
  const home = useDashboardPart((dashboard) => dashboard.home).data;
  const settings = useSettings(false).data?.settings;

  return home ? home.cards : settings?.homeCards;
};

// The saved cards with a change from Customize Home on its way laid over, so it shows at once.
const useCurrentHomeCards = () =>
  showSetting(useSavedHomeCards(), 'homeCards', usePendingSettings());

/** Home's cards in order, as this build shows them. */
export const useHomeCards = () => homeCardsOf(useCurrentHomeCards());

/** Every card saved, those of kinds this build doesn't show included, so an edit keeps them. */
export const useSavedCards = () => {
  const saved = useCurrentHomeCards();

  return Array.isArray(saved) ? storedHomeCards(saved) : [];
};

/** The cards Home shows, and those it hides while their view is off. */
export const useShownHomeCards = () => {
  const off = useViewsOff();
  const cards = useHomeCards();

  return {
    shown: cards.filter((card) => !hiddenBy(card, off)),
    hidden: cards.filter((card) => hiddenBy(card, off)),
  };
};
