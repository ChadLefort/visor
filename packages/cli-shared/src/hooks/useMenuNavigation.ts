import {
  clampFocusIndex,
  getJumpNavigationAction,
  getMenuWindow,
} from '@visor/cli-shared/navigation/menu-navigation';
import type { Dispatch, SetStateAction } from 'react';
import { useCallback, useMemo, useState } from 'react';

type UseMenuNavigationOptions = {
  total: number;
  visibleCount: number;
  initialFocusIndex?: number;
};

type UseMenuNavigationResult = {
  focusIndex: number;
  setFocusIndex: Dispatch<SetStateAction<number>>;
  resetFocus: () => void;
  visible: number;
  scrollStart: number;
  showScrollUp: boolean;
  showScrollDown: boolean;
  focusNext: () => void;
  focusPrev: () => void;
  focusFirst: () => void;
  focusLast: () => void;
  handleJumpInput: (input: string, shift?: boolean) => boolean;
};

const createFocusSetter =
  (
    total: number,
    setFocusIndex: Dispatch<SetStateAction<number>>,
    updater: (index: number) => number,
  ) =>
  () => {
    if (total === 0) return;

    setFocusIndex((index) => updater(clampFocusIndex(index, total)));
  };

const useJumpInputHandler = ({
  lastGPress,
  setLastGPress,
  focusFirst,
  focusLast,
}: {
  lastGPress: number;
  setLastGPress: Dispatch<SetStateAction<number>>;
  focusFirst: () => void;
  focusLast: () => void;
}) =>
  useCallback(
    (input: string, shift?: boolean) => {
      const action = getJumpNavigationAction(input, shift, lastGPress);

      if (action === 'end') {
        setLastGPress(0);
        focusLast();

        return true;
      }

      if (action === 'start') {
        focusFirst();
        setLastGPress(0);

        return true;
      }

      if (action === 'record') {
        setLastGPress(Date.now());

        return true;
      }

      setLastGPress(0);

      return false;
    },
    [focusFirst, focusLast, lastGPress, setLastGPress],
  );

export const useMenuNavigation = ({
  total,
  visibleCount,
  initialFocusIndex = 0,
}: UseMenuNavigationOptions): UseMenuNavigationResult => {
  const [requestedFocusIndex, setFocusIndex] = useState(initialFocusIndex);
  const [lastGPress, setLastGPress] = useState(0);

  const focusIndex = clampFocusIndex(requestedFocusIndex, total);

  const { visible, scrollStart, showScrollUp, showScrollDown } = useMemo(
    () => getMenuWindow(focusIndex, total, visibleCount),
    [focusIndex, total, visibleCount],
  );

  const focusNext = createFocusSetter(total, setFocusIndex, (index) =>
    Math.min(index + 1, total - 1),
  );

  const focusPrev = createFocusSetter(total, setFocusIndex, (index) => Math.max(index - 1, 0));

  const focusFirst = useCallback(() => {
    setFocusIndex(0);
  }, []);

  const focusLast = createFocusSetter(total, setFocusIndex, () => total - 1);

  const resetFocus = useCallback(() => {
    setFocusIndex(0);
  }, []);

  const handleJumpInput = useJumpInputHandler({ lastGPress, setLastGPress, focusFirst, focusLast });

  return {
    focusIndex,
    setFocusIndex,
    resetFocus,
    visible,
    scrollStart,
    showScrollUp,
    showScrollDown,
    focusNext,
    focusPrev,
    focusFirst,
    focusLast,
    handleJumpInput,
  };
};
