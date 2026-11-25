import type { DismissalState, DismissalStore } from './dismissal-sync';

/** Dismissals kept in memory, each write replacing the state whole, as a document commit does. */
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
