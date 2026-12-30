import { useEffect } from 'react';
import { create } from 'zustand';

export const useInputLockStore = create(() => ({ locked: false }));

export const useInputLock = (active: boolean) => {
  useEffect(() => {
    if (!active) return;

    useInputLockStore.setState({ locked: true });

    return () => useInputLockStore.setState({ locked: false });
  }, [active]);
};
