import type { KeyEvent } from '@opentui/core';
import { flushSync } from '@opentui/react';
import { isPaneFocused } from '@visor/cli-shared/app/focus';
import { useInputLockStore } from '@visor/cli-shared/input-lock/store';
import { keyName } from '@visor/cli-shared/navigation/key-name';
import { pageMoves } from '@visor/cli-shared/page/store';
import type { PageStore } from '@visor/cli-shared/page/store';
import { showPopup } from '@visor/cli-shared/popup/page-popups';

import { KeysList } from './KeysList';
import type { KeysListProps } from './KeysList';

type ShortcutsOptions = Omit<KeysListProps, 'moves'> & { page: PageStore };

export const useShortcuts = ({ page, ...places }: ShortcutsOptions) => {
  const openKeys = () =>
    showPopup(<KeysList moves={isPaneFocused() ? pageMoves(page.getState()) : []} {...places} />);

  const keys: Record<string, () => void> = {
    space: openKeys,
    '?': openKeys,
    'ctrl+p': places.openGoTo,
  };

  const takeKey = (event: KeyEvent) => {
    const open = useInputLockStore.getState().locked ? undefined : keys[keyName(event)];

    if (!open) return false;

    event.preventDefault();
    event.stopPropagation();
    // oxlint-disable-next-line visor/comments -- a terminal sends keys typed fast in one read
    // Drawn before the next key, so a fast "space g" finds the list listening.
    flushSync(open);

    return true;
  };

  return { openKeys, takeKey };
};
