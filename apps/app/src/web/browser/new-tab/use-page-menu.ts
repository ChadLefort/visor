import { isFavorite } from '@visor/shared/browser/new-tab';
import type { NewTabPage } from '@visor/shared/browser/new-tab';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { copyText } from '@visor/ui/controls/useCopy';
import { Link, Star, StarOff } from 'lucide-react';
import type { MouseEvent } from 'react';

import { useFavorites } from './use-new-tab-choices';

export const usePageMenu = (page: NewTabPage) => {
  const openMenu = useContextMenu();
  const { favorites, toggle } = useFavorites();
  const pinned = isFavorite(favorites, page.url);

  return {
    'data-context-menu': true,
    onContextMenu: (event: MouseEvent) =>
      openMenu?.(event, [
        [
          {
            id: 'favorite',
            label: pinned ? 'Remove from Favorites' : 'Add to Favorites',
            icon: pinned ? StarOff : Star,
            onAction: () => toggle(page),
          },
          {
            id: 'copy',
            label: 'Copy address',
            icon: Link,
            onAction: () => void copyText(page.url),
          },
        ],
      ]),
  };
};
