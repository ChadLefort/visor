import type { ScrollBoxRenderable } from '@opentui/core';
import { usePane } from '@visor/cli-shared/app/pane';
import { getVimScrollAction } from '@visor/cli-shared/utils/vim-scroll/actions';
import type { VimScrollAction } from '@visor/cli-shared/utils/vim-scroll/actions';
import { handleScrollAction } from '@visor/cli-shared/utils/vim-scroll/scroll';
import { useRef } from 'react';

import { useViewKeyboard } from './useViewKeyboard';

// The view's own title or filter row and its key line, with a blank row beside each.
const VIEW_CHROME = 4;
const MIN_VISIBLE = 10;

type UseVimScrollOptions = {
  enabled?: boolean;
  onBack?: () => void;
};

const handleBackAction = (action: VimScrollAction, onBack: (() => void) | undefined) => {
  if (action !== 'back') return false;

  onBack?.();

  return true;
};

export const useVimScroll = ({ enabled = true, onBack }: UseVimScrollOptions = {}) => {
  const scrollboxRef = useRef<ScrollBoxRenderable>(null);
  const viewportHeight = Math.max(MIN_VISIBLE, usePane().height - VIEW_CHROME);

  useViewKeyboard((event) => {
    if (!enabled) return;

    if (event.eventType !== 'press') return;

    const action = getVimScrollAction(event.name, event.shift, Boolean(onBack));

    if (handleBackAction(action, onBack)) return;

    handleScrollAction(scrollboxRef.current, action, viewportHeight, event.shift);
  });

  return { scrollboxRef, viewportHeight };
};
