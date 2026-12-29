import type { ScrollBoxRenderable } from '@opentui/core';
import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import { useInputLock } from '@visor/cli-shared/input-lock/store';
import { endKey } from '@visor/cli-shared/navigation/end-key';
import { keyName } from '@visor/cli-shared/navigation/key-name';
import { isBackKey } from '@visor/cli-shared/navigation/keyboard';
import { pressMove } from '@visor/cli-shared/navigation/moves';
import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { scrollKeys } from '@visor/cli-shared/navigation/scroll-keys';
import { useKeysOf } from '@visor/cli-shared/page/store';
import type { RefObject } from 'react';

type GithubLogKeyboardOptions = {
  box: RefObject<ScrollBoxRenderable | null>;
  searching: boolean;
  setSearching: (value: boolean) => void;
  moves: readonly PaneMove[];
  onBack: () => void;
};

export const useGithubLogViewerKeyboard = ({
  box,
  searching,
  setSearching,
  moves,
  onBack,
}: GithubLogKeyboardOptions) => {
  useInputLock(searching);
  useKeysOf('item', { here: moves, acts: [], press: () => false });

  const keys: Record<string, () => void> = {
    ...scrollKeys(box),
    J: () => box.current?.scrollBy(3),
    K: () => box.current?.scrollBy(-3),
  };

  useViewKeyboard((event) => {
    if (event.eventType !== 'press') return;

    if (searching) {
      if (event.name === 'escape') setSearching(false);

      return;
    }

    const key = keyName(event);

    if (isBackKey(key)) onBack();
    else if (keys[key]) keys[key]();
    else endKey(event, () => pressMove(moves, key));
  });
};
