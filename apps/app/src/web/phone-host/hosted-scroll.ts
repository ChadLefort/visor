import { VIM_SELECTOR } from '@visor/ui/vim/dom';

import { PhoneInputs } from '~/web/code/phone-protocol';
import { scrollMove } from '~/web/conversation/scroll-keys';
import { overSideScroller } from '~/web/shared/layout/side-scroller';

const MOVES = {
  down: 'scroll-line-down',
  up: 'scroll-line-up',
  'half-down': 'scroll-half-down',
  'half-up': 'scroll-half-up',
  'page-down': 'scroll-page-down',
  'page-up': 'scroll-page-up',
  first: 'top',
  last: 'bottom',
} as const;

export const scrollHosted = (input: unknown) => {
  const { motion, count } = PhoneInputs.scroll.parse(input);
  const pane = document.querySelector(VIM_SELECTOR.scroll);
  const scroller = pane?.querySelector('[data-code-preview]') ?? pane;

  if (scroller) scrollMove(scroller, MOVES[motion], count);
};

const deepElementAt = (x: number, y: number) => {
  let found = document.elementFromPoint(x, y);
  let inner = found?.shadowRoot?.elementFromPoint(x, y);

  while (inner && inner !== found) {
    found = inner;
    inner = found.shadowRoot?.elementFromPoint(x, y);
  }

  return found;
};

const parentOf = (element: Element) => {
  const root = element.getRootNode();

  return element.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
};

/** Whether what's under a point still scrolls that way, so a swipe there isn't the app's yet. */
export const scrollsSideways = (input: unknown) => {
  const { x, y, towards } = PhoneInputs.scrollsSideways.parse(input);
  const path: Element[] = [];

  for (let node = deepElementAt(x, y); node; node = parentOf(node)) path.push(node);

  return overSideScroller(path, towards);
};
