import type { KeyEvent } from '@opentui/core';
import { useKeyboard } from '@opentui/react';
import { isPopupOpen } from '@visor/cli-shared/popup/page-popups';
import { isWhichKeyActive } from '@visor/cli-shared/which-key/store';

import { isPaneFocused, isShellKey } from '../app/focus';

export const useViewKeyboard = (handler: (event: KeyEvent) => void) => {
  useKeyboard((event) => {
    if (isWhichKeyActive() || isPopupOpen() || !isPaneFocused() || isShellKey(event)) return;

    handler(event);

    // Backing out to the rail ends this key here, or the rail would take the same `h` as Home's
    // shortcut and send the keys straight back into the pane.
    if (!isPaneFocused()) event.stopPropagation();
  });
};
