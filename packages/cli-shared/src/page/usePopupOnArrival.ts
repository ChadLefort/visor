import { showPopup } from '@visor/cli-shared/popup/page-popups';
import { useEffect, useEffectEvent } from 'react';
import type { ReactNode } from 'react';

import { usePageStore } from './store';

const ARRIVED = 'arrived';

export const usePopupOnArrival = (popup: ReactNode) => {
  const store = usePageStore();
  const ready = Boolean(popup);

  const arrive = useEffectEvent(() => {
    const { picks, pick } = store.getState();

    if (picks[ARRIVED]) return;

    pick(ARRIVED, 'yes');
    showPopup(popup);
  });

  useEffect(() => {
    if (ready) arrive();
  }, [ready]);
};
