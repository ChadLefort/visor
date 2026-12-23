import type { KeyEvent } from '@opentui/core';
import { keyName } from '@visor/cli-shared/navigation/key-name';
import type { KeyHandler } from '@visor/cli-shared/navigation/key-name';
import { hintsOf, pressMove, startsPair } from '@visor/cli-shared/navigation/moves';
import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { PopupHostProvider } from '@visor/cli-shared/popup/host';
import { createContext, use, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import { useChat, useChatStore } from '../screen/store';
import type { ChatPane, ChatState, ChatStore } from '../screen/store';
import { leaderMove, writeMove } from './moves';

type KeyOwner = ChatPane | 'overlay' | 'conversation';

type MovesNow = (state: ChatState) => readonly PaneMove[];

type PaneKeys = { moves: MovesNow; handler?: KeyHandler };

const createPaneKeys = (store: ChatStore) => {
  const panes = new Map<KeyOwner, PaneKeys>();
  const readers = new Set<() => void>();
  let first: { owner: KeyOwner; key: string } | undefined;

  const changed = () => {
    for (const read of readers) read();
  };

  return {
    register: (owner: KeyOwner, pane: PaneKeys) => {
      panes.set(owner, pane);
      changed();

      return () => {
        if (panes.get(owner) !== pane) return;

        panes.delete(owner);
        changed();
      };
    },
    subscribe: (read: () => void) => {
      readers.add(read);

      return () => {
        readers.delete(read);
      };
    },
    movesOf: (owner: KeyOwner) => panes.get(owner)?.moves,
    listens: (owner: KeyOwner) => panes.has(owner),
    press: (owner: KeyOwner, event: KeyEvent) => {
      const pane = panes.get(owner);

      if (!pane) return false;

      const moves = pane.moves(store.getState());
      const key = keyName(event);
      const before = first?.owner === owner ? first.key : undefined;

      if (before) first = undefined;

      if (before === key) return pressMove(moves, `${key}${key}`);

      if (startsPair(moves, key)) {
        first = { owner, key };

        return true;
      }

      return pressMove(moves, key) || (pane.handler?.(event) ?? false);
    },
  };
};

const PaneKeysContext = createContext<ReturnType<typeof createPaneKeys> | null>(null);

export const PaneKeysProvider = ({ children }: { children: ReactNode }) => {
  const store = useChatStore();
  const [keys] = useState(() => createPaneKeys(store));

  return <PaneKeysContext.Provider value={keys}>{children}</PaneKeysContext.Provider>;
};

export const useKeyOwners = () => {
  const keys = use(PaneKeysContext);

  if (!keys) throw new Error('useKeyOwners() needs a PaneKeysProvider.');

  return keys;
};

export const usePaneMoves = (owner: KeyOwner, moves: MovesNow, handler?: KeyHandler) => {
  const keys = useKeyOwners();

  useLayoutEffect(() => keys.register(owner, { moves, handler }), [keys, owner, moves, handler]);
};

const NO_LIST: MovesNow = () => [];

export const usePaneKeys = (owner: KeyOwner, handler: KeyHandler) =>
  usePaneMoves(owner, NO_LIST, handler);

export const ChatPopups = ({ children }: { children: ReactNode }) => {
  const keys = useKeyOwners();
  const vim = useChat((state) => state.vim);
  const open = useChat((state) => state.open);

  return (
    <PopupHostProvider
      value={{
        vim,
        close: () => open(undefined),
        listen: (handler) => keys.register('overlay', { moves: NO_LIST, handler }),
      }}
    >
      {children}
    </PopupHostProvider>
  );
};

const withoutList = (owner: KeyOwner, state: ChatState) =>
  owner === state.pane && owner !== 'composer' ? [leaderMove(state), writeMove(state)] : [];

export const usePaneHints = (owner: KeyOwner, state: ChatState) => {
  const { subscribe, movesOf } = useKeyOwners();
  const moves = useSyncExternalStore(subscribe, () => movesOf(owner));

  return hintsOf(moves ? moves(state) : withoutList(owner, state));
};
