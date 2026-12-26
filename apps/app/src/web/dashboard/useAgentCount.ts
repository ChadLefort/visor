import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { useEffect } from 'react';

import { useDesktopBridge } from '~/web/shared/desktop-bridge';

export const useAgentCount = (dashboard: Dashboard | undefined) => {
  const setWorking = useDesktopBridge()?.setWorking;

  const count =
    dashboard && conversationsOf(dashboard).filter(({ status }) => status === 'running').length;

  useEffect(() => {
    if (count !== undefined) setWorking?.(count);
  }, [count, setWorking]);

  useEffect(() => () => setWorking?.(null), [setWorking]);
};
