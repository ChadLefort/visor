import { keyName } from '@visor/cli-shared/navigation/key-name';

import { usePaneKeys } from '../keys/keys';
import { useChat } from '../screen/store';

const CLOSES = new Set(['escape', 'q', 'return']);

export const useClosingKeys = () => {
  const open = useChat((state) => state.open);

  usePaneKeys('overlay', (event) => {
    if (CLOSES.has(keyName(event))) open(undefined);

    return true;
  });
};
