import { useRouterState } from '@tanstack/react-router';
import { useEffect, useLayoutEffect, useRef } from 'react';

import { usePaneWindow } from './pane-window';
import type { PageRouter } from './pane-window';

// oxlint-disable-next-line visor/comments -- the window scrolls a page alone, and main one in a pane or above the docked terminal
export const pageTop = (main: HTMLElement) => window.scrollY || main.scrollTop;

export const scrollPage = (main: HTMLElement, top: number) => {
  main.scrollTop = top;
  window.scrollTo(0, top);
};

// oxlint-disable-next-line visor/comments -- TanStack's scroll restoration serves only the window's router
export const usePaneScroll = (router: PageRouter) => {
  const main = useRef<HTMLElement>(null);
  const own = usePaneWindow((state) => state.appRouter !== router && Boolean(state.split));
  const tops = useRef(new Map<string, number>());

  const path = useRouterState({
    select: (state) => state.matches.at(-1)?.pathname ?? state.location.pathname,
  });

  const shown = useRef(path);

  useEffect(() => {
    if (!own) return undefined;

    return router.subscribe('onBeforeLoad', ({ fromLocation, pathChanged }) => {
      if (pathChanged && fromLocation && main.current) {
        tops.current.set(fromLocation.pathname, pageTop(main.current));
      }
    });
  }, [router, own]);

  useLayoutEffect(() => {
    const changed = shown.current !== path;

    shown.current = path;

    if (changed && own && main.current) scrollPage(main.current, tops.current.get(path) ?? 0);
  }, [path, own]);

  return main;
};
