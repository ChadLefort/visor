import { useLayoutEffect } from 'react';

import type { Drawn } from './landing';
import { useChatStore } from './store';

export const useDrawn = ({ dock, member, asking }: Drawn) => {
  const store = useChatStore();

  useLayoutEffect(
    () => store.getState().draws({ dock, member, asking }),
    [store, dock, member, asking],
  );
};
