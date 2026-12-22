import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { createContext, use, useLayoutEffect } from 'react';
import { createStore, useStore } from 'zustand';

import { usePagePane } from './page-pane';
import type { PagePane } from './page-pane';

export type PaneKeys = {
  here: readonly PaneMove[];
  acts: readonly PaneMove[];
  press: (key: string) => boolean;
};

type PageState = {
  pane: PagePane;
  listHidden: boolean;
  picks: Readonly<Record<string, string>>;
  folds: Readonly<Record<string, boolean>>;
  keys: Readonly<Partial<Record<PagePane, PaneKeys>>>;
  focus: (pane: PagePane) => void;
  toggleList: () => void;
  pick: (name: string, value: string) => void;
  fold: (id: string, open: boolean) => void;
  listen: (pane: PagePane, keys: PaneKeys) => () => void;
};

export const createPageStore = () =>
  createStore<PageState>()((set) => ({
    pane: 'list',
    listHidden: false,
    picks: {},
    folds: {},
    keys: {},
    focus: (pane) => set({ pane }),
    toggleList: () =>
      set(({ listHidden }) => ({ listHidden: !listHidden, pane: listHidden ? 'list' : 'item' })),
    pick: (name, value) => set(({ picks }) => ({ picks: { ...picks, [name]: value } })),
    fold: (id, open) => set(({ folds }) => ({ folds: { ...folds, [id]: open } })),
    listen: (pane, heard) => {
      set(({ keys }) => ({ keys: { ...keys, [pane]: heard } }));

      return () =>
        set(({ keys }) => (keys[pane] === heard ? { keys: { ...keys, [pane]: undefined } } : {}));
    },
  }));

export type PageStore = ReturnType<typeof createPageStore>;

const PageStoreContext = createContext<PageStore | null>(null);

export const PageStoreProvider = PageStoreContext.Provider;

export const usePageStore = () => {
  const store = use(PageStoreContext);

  if (!store) throw new Error('usePageStore() needs a PageStoreProvider.');

  return store;
};

export const usePage = <T>(read: (state: PageState) => T) => useStore(usePageStore(), read);

export const usePaneKeys = ({ here, acts, press }: PaneKeys) => {
  const { listen } = usePageStore().getState();
  const { pane } = usePagePane();

  useLayoutEffect(() => listen(pane, { here, acts, press }), [listen, pane, here, acts, press]);
};
