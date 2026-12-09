import { clampFocusIndex, getMenuWindow } from '@visor/cli-shared/navigation/menu-navigation';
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

export const useMenuNavigation = ({
  total,
  visibleCount,
  initialFocusIndex = 0,
}: UseMenuNavigationOptions): UseMenuNavigationResult => {
  const [requestedFocusIndex, setFocusIndex] = useState(initialFocusIndex);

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
  };
};
