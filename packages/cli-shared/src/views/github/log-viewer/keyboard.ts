import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import { useInputLock } from '@visor/cli-shared/input-lock/store';
import { endKey } from '@visor/cli-shared/navigation/end-key';
import { keyName } from '@visor/cli-shared/navigation/key-name';
import { pressMove } from '@visor/cli-shared/navigation/moves';
import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { useKeysOf } from '@visor/cli-shared/page/store';

type GithubLogKeyboardOptions = {
  searching: boolean;
  setSearching: (value: boolean) => void;
  moves: readonly PaneMove[];
};

export const useGithubLogViewerKeyboard = ({
  searching,
  setSearching,
  moves,
}: GithubLogKeyboardOptions) => {
  useInputLock(searching);
  useKeysOf('item', { here: moves, acts: [], press: () => false });

  useViewKeyboard((event) => {
    if (event.eventType !== 'press') return;

    if (!searching) endKey(event, () => pressMove(moves, keyName(event)));
    else if (event.name === 'escape') setSearching(false);
  });
};
