import type { KeyEvent } from '@opentui/core';
import { useKeyboard } from '@opentui/react';

import { isPaneFocused, isShellKey } from '../app/focus';
import { isWhichKeyActive } from './useWhichKeyLock';

/** A view's keys: only while the pane has focus, and never the shell's own. */
export const useViewKeyboard = (handler: (event: KeyEvent) => void) => {
  useKeyboard((event) => {
    if (isWhichKeyActive() || !isPaneFocused() || isShellKey(event)) return;

    handler(event);

    // Backing out to the rail ends this key here, or the rail would take the same `h` as Home's
    // shortcut and send the keys straight back into the pane.
    if (!isPaneFocused()) event.stopPropagation();
  });
};
