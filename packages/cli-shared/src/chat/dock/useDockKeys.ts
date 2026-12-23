import { keyName } from '@visor/cli-shared/navigation/key-name';
import { pressMove } from '@visor/cli-shared/navigation/moves';
import { useLayoutEffect } from 'react';

import { usePaneMoves } from '../keys/keys';
import { useChat, useChatStore } from '../screen/store';
import { dockMoves, dockPlace } from './dock-list';
import type { DockContents } from './dock-list';

const STEPS: Readonly<Record<string, number>> = { j: 1, down: 1, k: -1, up: -1 };

const useFirstRow = ({ lists }: DockContents) => {
  const store = useChatStore();
  const entered = useChat(({ pane, selected }) => pane === 'dock' && !selected.dock);
  const first = entered ? dockPlace(lists).row?.id : undefined;

  useLayoutEffect(() => {
    if (first) store.getState().select('dock', first);
  }, [store, first]);
};

export const useDockKeys = (dock: DockContents) => {
  const store = useChatStore();
  const { lists } = dock;

  useFirstRow(dock);

  usePaneMoves(
    'dock',
    (state) => dockMoves(dock, state),
    (event) => {
      const key = keyName(event);
      const { selected, select, focus, write } = store.getState();
      const { rows, at } = dockPlace(lists, selected.dock);
      const step = STEPS[key];

      if (key === 'o' || key === 'l') return pressMove(dockMoves(dock, store.getState()), 'enter');

      if (!step) return false;

      const next = rows[at + step];

      if (next) select('dock', next.id);
      else if (step > 0) write();
      else focus('transcript');

      return true;
    },
  );
};
