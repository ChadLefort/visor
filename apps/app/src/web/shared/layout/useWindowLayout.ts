import { use, useLayoutEffect } from 'react';

import { PaneContext } from '~/web/panes/window/pane-window';
import { usePaneCovered } from '~/web/panes/window/usePaneCovered';

export type WindowLayout = 'jira-board' | 'new-chat';

// oxlint-disable-next-line visor/comments -- the Mac app's WebKit kept a :has() match on the shell after the page left, which left the next page unable to scroll
export const useWindowLayout = (layout?: WindowLayout) => {
  const pane = use(PaneContext);
  const tile = pane?.tiled ? pane.id : undefined;
  const hidden = usePaneCovered() && !tile;

  useLayoutEffect(() => {
    if (!layout || hidden) return;

    const marked = tile
      ? document.querySelector<HTMLElement>(`[data-pane="${tile}"]`)
      : document.documentElement;

    if (!marked) return;

    marked.dataset.layout = layout;

    return () => {
      if (marked.dataset.layout === layout) delete marked.dataset.layout;
    };
  }, [hidden, layout, tile]);
};
