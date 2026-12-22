import { useLayoutEffect } from 'react';

import type { Drawn } from './landing';
import { useChatStore } from './store';

export const useDrawn = ({ dock, recent, member }: Drawn) => {
  const store = useChatStore();

  useLayoutEffect(
    () => store.getState().draws({ dock, recent, member }),
    [store, dock, recent, member],
  );
};
