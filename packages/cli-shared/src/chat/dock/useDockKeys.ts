import { keyName } from '../keys/key-name';
import { usePaneKeys } from '../keys/keys';
import { useChatStore } from '../screen/store';
import { dockPlace } from './dock-list';
import type { DockList } from './dock-list';

const OPENING: ReadonlySet<string> = new Set(['return', 'o', 'l']);

const STEPS: Readonly<Record<string, number>> = { j: 1, down: 1, k: -1, up: -1 };

export const useDockKeys = (lists: readonly DockList[]) => {
  const store = useChatStore();

  usePaneKeys('dock', (event) => {
    const key = keyName(event);
    const { selected, select, focus, write } = store.getState();
    const { rows, at, row } = dockPlace(lists, selected.dock);
    const step = STEPS[key];

    if (step) {
      const next = rows[at + step];

      if (next) select('dock', next.id);
      else if (step > 0) write();
      else focus('transcript');

      return true;
    }

    const run = OPENING.has(key) ? row?.open : row?.keys?.[key];

    run?.();

    return run !== undefined;
  });
};
