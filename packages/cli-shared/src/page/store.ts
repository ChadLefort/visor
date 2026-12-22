import { focusPane } from '@visor/cli-shared/app/focus';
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
  settle?: () => void;
};

type KeysOwner = PagePane | 'page';

type PageState = {
  pane: PagePane;
  listHidden: boolean;
  picks: Readonly<Record<string, string>>;
  spots: Readonly<Record<string, number>>;
  folds: Readonly<Record<string, boolean>>;
  keys: Readonly<Partial<Record<KeysOwner, PaneKeys>>>;
  focus: (pane: PagePane) => void;
  toggleList: () => void;
  pick: (name: string, value: string, spot?: number) => void;
  fold: (id: string, open: boolean) => void;
  listen: (owner: KeysOwner, keys: PaneKeys) => () => void;
};

export const createPageStore = () =>
  createStore<PageState>()((set) => ({
    pane: 'list',
    listHidden: readListHidden(),
    picks: {},
    spots: {},
    folds: {},
    keys: {},
    focus: (pane) => set({ pane }),
    toggleList: () =>
      set(({ listHidden }) => ({ listHidden: !listHidden, pane: listHidden ? 'list' : 'item' })),
    pick: (name, value, spot) =>
      set(({ picks, spots }) => ({
        picks: { ...picks, [name]: value },
        spots: spot === undefined ? spots : { ...spots, [name]: spot },
      })),
    fold: (id, open) => set(({ folds }) => ({ folds: { ...folds, [id]: open } })),
    listen: (owner, heard) => {
      set(({ keys }) => ({ keys: { ...keys, [owner]: heard } }));

      return () =>
        set(({ keys }) => (keys[owner] === heard ? { keys: { ...keys, [owner]: undefined } } : {}));
    },
  }));

export const focusedKeys = ({ keys, pane }: PageState) => keys[pane] ?? keys.item;

const act = (state: PageState, run: () => void) => () => {
  focusPane(true);

  for (const keys of new Set([state.keys.list, focusedKeys(state)])) keys?.settle?.();

  run();
};

export const pageMoves = (state: PageState): PaneMove[] =>
  [
    ...(focusedKeys(state)?.here ?? []),
    ...(state.keys.item?.acts ?? []),
    ...(state.keys.page?.here ?? []),
  ].map((move) => (move.run ? { ...move, run: act(state, move.run) } : move));

export type PageStore = ReturnType<typeof createPageStore>;

const PageStoreContext = createContext<PageStore | null>(null);

export const PageStoreProvider = PageStoreContext.Provider;

export const usePageStore = () => {
  const store = use(PageStoreContext);

  if (!store) throw new Error('usePageStore() needs a PageStoreProvider.');

  return store;
};

export const usePage = <T>(read: (state: PageState) => T) => useStore(usePageStore(), read);

export const useLitId = (name: string, ids: readonly string[], start?: string) => {
  const picked = usePage((state) => state.picks[name]) ?? start;
  const spot = usePage((state) => state.spots[name]) ?? 0;

  return picked !== undefined && ids.includes(picked)
    ? picked
    : ids[Math.min(spot, ids.length - 1)];
};

export const useTakeFocus = () => {
  const { focus } = usePageStore().getState();
  const { pane } = usePagePane();

  return () => {
    focusPane(true);
    focus(pane);
  };
};

export const useKeysOf = (owner: KeysOwner, { here, acts, press, settle }: PaneKeys) => {
  const { listen } = usePageStore().getState();

  useLayoutEffect(
    () => listen(owner, { here, acts, press, settle }),
    [listen, owner, here, acts, press, settle],
  );
};

export const usePaneKeys = (keys: PaneKeys) => useKeysOf(usePagePane().pane, keys);
