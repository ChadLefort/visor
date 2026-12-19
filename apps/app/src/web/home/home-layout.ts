import { homeCardsOf, homeUsageCornerOf } from '@visor/shared/home/home-cards';
import type { HomeCard, HomeCardKind } from '@visor/shared/home/home-cards';
import { viewOn } from '@visor/shared/navigation/views';
import type { ViewId } from '@visor/shared/navigation/views';

import { useDashboardPart } from '~/web/data/dashboard';
import { showSetting, usePendingSettings } from '~/web/settings/setting-changes';
import { useSettings } from '~/web/settings/useSettings';
import { useViewsOff } from '~/web/views/useViews';

const HOME_CARD_VIEWS: Partial<Record<HomeCardKind, ViewId>> = {
  today: 'calendar',
  todos: 'todos',
};

export const hiddenBy = (card: HomeCard, off: readonly ViewId[]) => {
  const view = HOME_CARD_VIEWS[card.kind];

  return view && !viewOn(view, off) ? view : undefined;
};

const useSavedHome = () => {
  const home = useDashboardPart((dashboard) => dashboard.home).data;
  const settings = useSettings(false).data?.settings;

  return home ?? { cards: settings?.homeCards, usage: settings?.homeUsage };
};

export const useHomeCards = () =>
  homeCardsOf(showSetting(useSavedHome().cards, 'homeCards', usePendingSettings()));

export const useHomeUsageCorner = () =>
  homeUsageCornerOf(showSetting(useSavedHome().usage, 'homeUsage', usePendingSettings()));

export const useShownHomeCards = () => {
  const off = useViewsOff();
  const cards = useHomeCards();

  return {
    shown: cards.filter((card) => !hiddenBy(card, off)),
    hidden: cards.filter((card) => hiddenBy(card, off)),
  };
};
