import { useEffect } from 'react';

import { keyName } from '../keys/key-name';
import { usePaneMoves } from '../keys/keys';
import { pressMove } from '../keys/moves';
import { useChat, useChatStore } from '../screen/store';
import { dockMoves, dockPlace, dockRows } from './dock-list';
import type { DockContents, DockList } from './dock-list';

const STEPS: Readonly<Record<string, number>> = { j: 1, down: 1, k: -1, up: -1 };

const hasRows = (list: DockList) => dockRows(list).length > 0;

export const useDockKeys = (dock: DockContents) => {
  const store = useChatStore();
  const { lists } = dock;
  const stranded = useChat((state) => state.pane === 'dock') && !lists.some(hasRows);

  useEffect(() => {
    if (stranded) store.getState().write();
  }, [store, stranded]);

  usePaneMoves(
    'dock',
    (state) => dockMoves(dock, state),
    (event) => {
      const key = keyName(event);
      const { selected, select, focus, write } = store.getState();
      const { rows, at, row } = dockPlace(lists, selected.dock);
      const step = STEPS[key];

      if (key === 'o' || key === 'l') return pressMove(row?.moves ?? [], 'enter');

      if (!step) return false;

      const next = rows[at + step];

      if (next) select('dock', next.id);
      else if (step > 0) write();
      else focus('transcript');

      return true;
    },
  );
};
