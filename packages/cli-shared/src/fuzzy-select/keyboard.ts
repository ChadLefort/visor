import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';

import { handleNormalModeKey, handleSearchModeKey } from './logic';

type NavigationActions = {
  focusNext: () => void;
  focusPrev: () => void;
  pageDown: () => void;
  pageUp: () => void;
  jumpToStart: () => void;
  jumpToEnd: () => void;
};

type UseFuzzySelectKeyboardOptions = NavigationActions & {
  mode: 'normal' | 'search';
  setMode: (mode: 'normal' | 'search') => void;
  selectCurrent: () => void;
  backOrClear: () => void;
  clearQuery: () => void;
  lastKeyRef: { current: string };
  lastGPressRef: { current: number };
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
  lastKeyRef,
  lastGPressRef,
}: UseFuzzySelectKeyboardOptions) => {
  useViewKeyboard((event) => {
    if (event.eventType !== 'press') return;

    if (mode === 'search') {
      handleSearchModeKey(event.name, event.ctrl, {
        setNormalMode: () => setMode('normal'),
        focusNext,
        focusPrev,
        pageDown,
        pageUp,
        selectCurrent,
      });

      return;
    }

    const nextState = handleNormalModeKey(
      event.name,
      event.ctrl,
      event.shift,
      {
        setSearchMode: () => setMode('search'),
        focusNext,
        focusPrev,
        pageDown,
        pageUp,
        selectCurrent,
        backOrClear,
        clearQuery,
        jumpToStart,
        jumpToEnd,
      },
      { lastKey: lastKeyRef.current, lastGPress: lastGPressRef.current },
    );

    lastKeyRef.current = nextState.lastKey;
    lastGPressRef.current = nextState.lastGPress;
  });
};
