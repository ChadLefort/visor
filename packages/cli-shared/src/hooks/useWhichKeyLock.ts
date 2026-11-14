import { create } from 'zustand';

type WhichKeyState = {
  active: boolean;
  prefix: string | null;
  setActive: (active: boolean) => void;
  setPrefix: (prefix: string | null) => void;
};

export const useWhichKeyStore = create<WhichKeyState>()((set) => ({
  active: false,
  prefix: null,
  setActive: (active) => {
    set((state) => (state.active === active ? state : { active }));
  },
  setPrefix: (prefix) => {
    set((state) => (state.prefix === prefix ? state : { prefix }));
  },
}));

export const isWhichKeyActive = () => useWhichKeyStore.getState().active;
export const setWhichKeyActive = (next: boolean) => useWhichKeyStore.getState().setActive(next);

export const setWhichKeyPrefix = (next: string | null) =>
  useWhichKeyStore.getState().setPrefix(next);
