import { VIM_SELECTOR } from '@visor/ui/vim/dom';

import { PhoneInputs } from '~/web/code/phone-protocol';
import { scrollMove } from '~/web/conversation/scroll-keys';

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
