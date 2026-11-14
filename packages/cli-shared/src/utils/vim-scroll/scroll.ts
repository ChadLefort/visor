import type { ScrollBoxRenderable } from '@opentui/core';

import type { VimScrollAction } from './actions';

const scrollActionHandlers: Record<
  Exclude<VimScrollAction, 'back' | null>,
  (scrollbox: ScrollBoxRenderable | null, viewportHeight: number, shift: boolean) => void
> = {
  'step-down': (scrollbox, _viewportHeight, shift) => {
    scrollbox?.scrollBy(shift ? 3 : 1);
  },
  'step-up': (scrollbox, _viewportHeight, shift) => {
    scrollbox?.scrollBy(shift ? -3 : -1);
  },
  'half-down': (scrollbox, viewportHeight) => {
    scrollbox?.scrollBy(Math.floor(viewportHeight / 2));
  },
  'half-up': (scrollbox, viewportHeight) => {
    scrollbox?.scrollBy(-Math.floor(viewportHeight / 2));
  },
  end: (scrollbox) => {
    scrollbox?.scrollTo(scrollbox.scrollHeight);
  },
  start: (scrollbox) => {
    scrollbox?.scrollTo(0);
  },
};

export const handleScrollAction = (
  scrollbox: ScrollBoxRenderable | null,
  action: VimScrollAction | undefined,
  viewportHeight: number,
  shift: boolean,
) => {
  if (!action || action === 'back') return;

  scrollActionHandlers[action](scrollbox, viewportHeight, shift);
};
