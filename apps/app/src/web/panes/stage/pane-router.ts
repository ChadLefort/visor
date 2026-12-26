import { createMemoryHistory, createRouter } from '@tanstack/react-router';
import type { HistoryState, RouterHistory } from '@tanstack/react-router';
import { startTransition } from 'react';

import type { PageRouter } from '../window/pane-window';

export type Step = 'push' | 'replace' | 'go';

type PaneRouterHooks = {
  take: (router: PageRouter, path: string, how: Step, fromPage?: boolean) => boolean;
  moved: (router: PageRouter, action: string) => void;
};

const entries = new WeakMap<PageRouter, string[]>();

export const entriesOf = (router: PageRouter) => entries.get(router) ?? [];

export const indexOf = ({ history }: PageRouter) => history.location.state.__TSR_index;

// oxlint-disable-next-line visor/comments -- URLSearchParams would encode the rest of the query again
export const pageHref = (href: string) => {
  const [address = '', ...hash] = href.split('#');
  const [path = '', ...search] = address.split('?');

  const kept = search
    .join('?')
    .split('&')
    .filter((part) => part && !/^(?:terminal|zen)(?:=|$)/.test(part));

  return [`${path}${kept.length > 0 ? `?${kept.join('&')}` : ''}`, ...hash].join('#');
};

export const makeRouter = (app: PageRouter, href: string, { take, moved }: PaneRouterHooks) => {
  const list = [pageHref(href)];
  const history = createMemoryHistory({ initialEntries: list });
  const { push, replace, go } = history;
  // oxlint-disable-next-line visor/comments -- createRouter leaves itself in this global, which TanStack Start reads
  const known = self.__TSR_ROUTER__;

  const router: PageRouter = createRouter({
    ...app.options,
    history,
    scrollRestoration: false,
    defaultViewTransition: false,
  });

  const { commitLocation } = router;

  self.__TSR_ROUTER__ = known;
  entries.set(router, list);

  history.push = (path, state: HistoryState | undefined, options) => {
    const to = pageHref(path);

    if (!take(router, to, 'push', state?.fromPage)) push(to, state, options);
  };

  history.replace = (path, state, options) => {
    const to = pageHref(path);

    if (!take(router, to, 'replace')) replace(to, state, options);
  };

  history.go = (by, options) => {
    const to = list[indexOf(router) + by];

    if (to !== undefined && !take(router, to, 'go')) go(by, options);
  };

  history.back = (options) => history.go(-1, options);
  history.forward = (options) => history.go(1, options);

  // oxlint-disable-next-line visor/comments -- TanStack reloads a page that is already open without a push, and a pane waiting for a page wants it too
  router.commitLocation = async (next) => {
    const { href: here } = history.location;

    if (next.replace || pageHref(next.href) !== here || !take(router, here, 'push')) {
      await commitLocation(next);
    }
  };

  // oxlint-disable-next-line visor/comments -- false stops TanStack's onRendered, whose handler scrolls the window
  router.startTransition = async (change) => {
    startTransition(change);

    return false;
  };

  // oxlint-disable-next-line typescript/no-misused-promises -- as TanStack's own provider subscribes it
  history.subscribe(router.load);
  history.subscribe(({ action }) => moved(router, action.type));

  return router;
};

// oxlint-disable-next-line visor/comments -- a page that finishes late navigates with the router it was drawn with
export const passOn = ({ history }: PageRouter, to: RouterHistory) => {
  history.push = to.push;
  history.replace = to.replace;
};
