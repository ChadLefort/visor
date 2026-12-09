import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import { searchListAction, useListKeys } from '@visor/cli-shared/navigation/list-keys';
import type { ListAction } from '@visor/cli-shared/navigation/list-keys';
import { useRef } from 'react';

type UseFuzzySelectKeyboardOptions = {
  mode: 'normal' | 'search';
  setMode: (mode: 'normal' | 'search') => void;
  focusNext: () => void;
  focusPrev: () => void;
  pageDown: () => void;
  pageUp: () => void;
  jumpToStart: () => void;
  jumpToEnd: () => void;
  selectCurrent: () => void;
  backOrClear: () => void;
  clearQuery: () => void;
};

export const useFuzzySelectKeyboard = ({
  mode,
  setMode,
  focusNext,
  focusPrev,
  pageDown,
  pageUp,
  jumpToStart,
  jumpToEnd,
  selectCurrent,
  backOrClear,
  clearQuery,
}: UseFuzzySelectKeyboardOptions) => {
  const readListKey = useListKeys();
  const pendingD = useRef(false);

  const run: Record<ListAction, () => void> = {
    next: focusNext,
    prev: focusPrev,
    'page-down': pageDown,
    'page-up': pageUp,
    select: selectCurrent,
    back: backOrClear,
    first: jumpToStart,
    last: jumpToEnd,
  };

  useViewKeyboard((event) => {
    if (event.eventType !== 'press') return;

    if (mode === 'search') {
      const action = searchListAction(event);

      if (event.name === 'escape') setMode('normal');

      if (action) run[action]();

      return;
    }

    const action = readListKey(event);
    const d = event.name === 'd' && !event.ctrl;
    const clears = d && pendingD.current;

    pendingD.current = d && !clears;

    if (event.name === '/') setMode('search');
    else if (clears) clearQuery();
    else if (action) run[action]();
  });
};
