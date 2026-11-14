import { useLayoutEffect } from 'react';

export type WindowLayout = 'board' | 'jira-board' | 'new-chat';

/**
 * Marks the root with `data-layout` while a page that fills the window is shown, so the shell stops
 * scrolling and the page's own parts scroll instead. The Mac app's WebKit kept a `:has()` match on
 * the shell after the page left, which left the next page unable to scroll.
 */
export const useWindowLayout = (layout?: WindowLayout) => {
  useLayoutEffect(() => {
    if (!layout) return;

    const root = document.documentElement;

    root.dataset.layout = layout;

    return () => {
      if (root.dataset.layout === layout) delete root.dataset.layout;
    };
  }, [layout]);
};
