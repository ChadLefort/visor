export const clampFocusIndex = (focusIndex: number, total: number) => {
  if (total === 0) return 0;

  return Math.min(focusIndex, total - 1);
};

export const getMenuWindow = (focusIndex: number, total: number, visibleCount: number) => {
  const visible = Math.min(visibleCount, total);
  let scrollStart = 0;

  if (focusIndex >= visible) {
    scrollStart = focusIndex - visible + 1;
  }

  if (scrollStart + visible > total) {
    scrollStart = Math.max(0, total - visible);
  }

  return {
    visible,
    scrollStart,
    showScrollUp: scrollStart > 0,
    showScrollDown: scrollStart + visible < total,
  };
};

export const getJumpNavigationAction = (
  input: string,
  shift: boolean | undefined,
  lastGPress: number,
) => {
  if (input === 'g' && shift) return 'end';

  if (input !== 'g') return 'reset';

  if (lastGPress > 0) return 'start';

  return 'record';
};
