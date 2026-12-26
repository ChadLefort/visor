import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { use } from 'react';

import { tabOf } from '../tabs/tab-state';
import { onlyShown, PaneContext, usePaneWindow } from './pane-window';

export const usePaneCovered = () => {
  const pane = use(PaneContext)?.id;
  const narrow = useIsMobile();

  return usePaneWindow(({ split }) => {
    if (!split || pane === undefined) return false;

    if (narrow) return onlyShown(split) !== pane;

    const { maximized } = split.layout;

    return maximized ? maximized !== pane : tabOf(split, pane)?.id !== split.tab;
  });
};
