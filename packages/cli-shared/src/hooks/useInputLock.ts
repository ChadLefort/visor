import { useInputLockStore } from '@visor/cli-shared/utils/input-lock/store';
import { useEffect } from 'react';

export const useInputLock = (active: boolean) => {
  const acquire = useInputLockStore((state) => state.acquire);

  useEffect(() => {
    if (!active) return;

    return acquire();
  }, [active, acquire]);
};
