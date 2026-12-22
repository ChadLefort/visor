import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { createContext, use, useLayoutEffect } from 'react';
import { createStore, useStore } from 'zustand';

import { readListHidden } from './kept-list';
import { usePagePane } from './page-pane';
import type { PagePane } from './page-pane';

export type PaneKeys = {
  here: readonly PaneMove[];
  acts: readonly PaneMove[];
  press: (key: string) => boolean;
};

type KeysOwner = PagePane | 'page';

type PageState = {
  pane: PagePane;
  listHidden: boolean;
  picks: Readonly<Record<string, string>>;
  folds: Readonly<Record<string, boolean>>;
  keys: Readonly<Partial<Record<KeysOwner, PaneKeys>>>;
  focus: (pane: PagePane) => void;
  toggleList: () => void;
  pick: (name: string, value: string) => void;
  fold: (id: string, open: boolean) => void;
  listen: (owner: KeysOwner, keys: PaneKeys) => () => void;
};

export const createPageStore = () =>
  createStore<PageState>()((set) => ({
    pane: 'list',
    listHidden: readListHidden(),
    picks: {},
    folds: {},
    keys: {},
    focus: (pane) => set({ pane }),
    toggleList: () =>
      set(({ listHidden }) => ({ listHidden: !listHidden, pane: listHidden ? 'list' : 'item' })),
    pick: (name, value) => set(({ picks }) => ({ picks: { ...picks, [name]: value } })),
    fold: (id, open) => set(({ folds }) => ({ folds: { ...folds, [id]: open } })),
    listen: (owner, heard) => {
      set(({ keys }) => ({ keys: { ...keys, [owner]: heard } }));

      return () =>
        set(({ keys }) => (keys[owner] === heard ? { keys: { ...keys, [owner]: undefined } } : {}));
    },
  }));

export const focusedKeys = ({ keys, pane }: PageState) => keys[pane] ?? keys.item;

export const pageMoves = (state: PageState): PaneMove[] => [
  ...(focusedKeys(state)?.here ?? []),
  ...(state.keys.item?.acts ?? []),
  ...(state.keys.page?.here ?? []),
];

export type PageStore = ReturnType<typeof createPageStore>;

const PageStoreContext = createContext<PageStore | null>(null);

export const PageStoreProvider = PageStoreContext.Provider;

export const usePageStore = () => {
  const store = use(PageStoreContext);

  if (!store) throw new Error('usePageStore() needs a PageStoreProvider.');

  return store;
};

export const usePage = <T>(read: (state: PageState) => T) => useStore(usePageStore(), read);

export const useKeysOf = (owner: KeysOwner, { here, acts, press }: PaneKeys) => {
  const { listen } = usePageStore().getState();

  useLayoutEffect(() => listen(owner, { here, acts, press }), [listen, owner, here, acts, press]);
};

export const usePaneKeys = (keys: PaneKeys) => useKeysOf(usePagePane().pane, keys);
