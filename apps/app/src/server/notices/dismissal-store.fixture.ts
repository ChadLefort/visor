import type { DismissalState, DismissalStore } from './dismissal-sync';

export const memoryDismissals = (): DismissalStore => {
  let state: DismissalState = {};

  return {
    read: async () => structuredClone(state),
    update: async (change) => {
      const next = structuredClone(state);
      const result = change(next);

      state = next;

      return result;
    },
  };
};
