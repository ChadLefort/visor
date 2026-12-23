import { useEffect } from 'react';
import { create } from 'zustand';

type InputLockState = {
  count: number;
  locked: boolean;
  acquire: () => () => void;
};

export const useInputLockStore = create<InputLockState>()((set) => ({
  count: 0,
  locked: false,
  acquire: () => {
    let released = false;

    set((state) => {
      const count = state.count + 1;

      return { count, locked: count > 0 };
    });

    return () => {
      if (released) return;

      released = true;
      set((state) => {
        const count = Math.max(0, state.count - 1);

        return { count, locked: count > 0 };
      });
    };
  },
}));

export const useInputLock = (active: boolean) => {
  const acquire = useInputLockStore((state) => state.acquire);

  useEffect(() => {
    if (!active) return;

    return acquire();
  }, [active, acquire]);
};
