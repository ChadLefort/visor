import {
  favoritesOf,
  MAX_FAVORITES,
  newTabSectionsOf,
  toggledFavorite,
} from '@visor/shared/browser/new-tab-choices';
import type {
  Favorite,
  NewTabSection,
  NewTabSectionId,
} from '@visor/shared/browser/new-tab-choices';
import { toast } from '@visor/ui/toasts/toast';

import { useSavedBrowser } from '~/web/browser/settings/saved-browser';
import { showSetting, usePendingSettings, useSettingChanges } from '~/web/settings/setting-changes';

const isStandard = (sections: readonly NewTabSection[]) =>
  newTabSectionsOf(undefined).every(
    ({ id, on }, at) => sections[at]?.id === id && sections[at].on === on,
  );

export const useFavorites = () => {
  const saved = useSavedBrowser()?.favorites;
  const favorites = favoritesOf(showSetting(saved, 'browserFavorites', usePendingSettings()));
  const changes = useSettingChanges();

  const toggle = (page: Favorite) => {
    const next = toggledFavorite(favorites, page);

    if (next) {
      changes.set('browserFavorites', next.length ? next : undefined, 'change your favorites');
    } else if (favorites.length >= MAX_FAVORITES) {
      toast.error(`Favorites hold ${MAX_FAVORITES} sites. Remove one to add another.`);
    } else toast.error("This page can't be a favorite.");
  };

  return { favorites, toggle };
};

export const useNewTabSections = () => {
  const saved = useSavedBrowser()?.sections;
  const sections = newTabSectionsOf(showSetting(saved, 'newTabSections', usePendingSettings()));
  const changes = useSettingChanges();

  const save = (next?: NewTabSection[]) =>
    changes.set(
      'newTabSections',
      next && !isStandard(next) ? next : undefined,
      'change what a new tab shows',
    );

  return {
    sections,
    turn: (id: NewTabSectionId, on: boolean) =>
      save(sections.map((section) => (section.id === id ? { id, on } : section))),
    reorder: (ids: string[]) =>
      save(ids.flatMap((id) => sections.find((section) => section.id === id) ?? [])),
    reset: () => save(),
  };
};
