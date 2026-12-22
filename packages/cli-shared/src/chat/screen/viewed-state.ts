import { keptViewed, withViewed } from '@visor/shared/code/viewed-files';

export type ViewedState = {
  viewed: readonly string[];
  markViewed: (fingerprint: string, viewed: boolean) => void;
  restoreViewed: (kept: readonly string[]) => void;
};

type SetViewed = (change: (state: ViewedState) => Partial<ViewedState>) => void;

export const createViewed = (set: SetViewed): ViewedState => ({
  viewed: [],
  markViewed: (fingerprint, value) =>
    set(({ viewed }) => ({ viewed: keptViewed(withViewed(viewed, fingerprint, value)) })),
  restoreViewed: (kept) => set(({ viewed }) => ({ viewed: keptViewed([...kept, ...viewed]) })),
});
