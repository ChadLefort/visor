import type { BoxRenderable, ScrollBoxRenderable } from '@opentui/core';
import { useCallback, useEffect, useRef } from 'react';

const CHROME_OVERHEAD = 8;
const MIN_HEIGHT = 10;

type UseScrollNavigationOptions = {
  total: number;
  focusIndex: number;
  setFocusIndex: (updater: (i: number) => number) => void;
  chromeOverhead?: number;
  minHeight?: number;
};

type UseScrollNavigationResult = {
  scrollboxRef: React.RefObject<ScrollBoxRenderable | null>;
  listHeight: number;
  focusNext: () => void;
  focusPrev: () => void;
  pageDown: () => void;
  pageUp: () => void;
  jumpToStart: () => void;
  jumpToEnd: () => void;
  setItemRef: (index: number, el: BoxRenderable | null) => void;
};

const getListHeight = (chromeOverhead: number, minHeight: number) =>
  Math.max(minHeight, (process.stdout.rows || 40) - chromeOverhead);

export const getScrollTarget = ({
  itemTop,
  itemBottom,
  viewportTop,
  viewportHeight,
}: {
  itemTop: number;
  itemBottom: number;
  viewportTop: number;
  viewportHeight: number;
}) => {
  const viewportBottom = viewportTop + viewportHeight;

  if (itemTop < viewportTop) return itemTop;

  if (itemBottom > viewportBottom) return Math.max(0, itemBottom - viewportHeight);

  return null;
};

const scrollToFocusedItem = (
  scrollbox: ScrollBoxRenderable | null,
  item: BoxRenderable | null,
  focusIndex: number,
) => {
  if (!scrollbox || !item || scrollbox.viewport.height <= 0) {
    scrollbox?.scrollTo(focusIndex);

    return;
  }

  const itemTop = Math.max(0, item.y - scrollbox.content.y);
  const itemBottom = itemTop + item.height;

  const target = getScrollTarget({
    itemTop,
    itemBottom,
    viewportTop: scrollbox.scrollTop,
    viewportHeight: scrollbox.viewport.height,
  });

  if (target !== null) scrollbox.scrollTo(target);
};

const updateFocusedIndex = (
  total: number,
  setFocusIndex: (updater: (i: number) => number) => void,
  updater: (index: number) => number,
) => {
  if (total > 0) {
    setFocusIndex(updater);
  }
};

export const useScrollNavigation = ({
  total,
  focusIndex,
  setFocusIndex,
  chromeOverhead = CHROME_OVERHEAD,
  minHeight = MIN_HEIGHT,
}: UseScrollNavigationOptions): UseScrollNavigationResult => {
  const scrollboxRef = useRef<ScrollBoxRenderable>(null);
  const itemRefs = useRef<(BoxRenderable | null)[]>([]);
  const listHeight = getListHeight(chromeOverhead, minHeight);
  const pageSize = Math.floor(listHeight / 2);

  const setItemRef = useCallback((index: number, el: BoxRenderable | null) => {
    itemRefs.current[index] = el;
  }, []);

  useEffect(() => {
    scrollToFocusedItem(scrollboxRef.current, itemRefs.current[focusIndex], focusIndex);
  }, [focusIndex]);

  return {
    scrollboxRef,
    listHeight,
    focusNext: () =>
      updateFocusedIndex(total, setFocusIndex, (index) => Math.min(index + 1, total - 1)),
    focusPrev: () => updateFocusedIndex(total, setFocusIndex, (index) => Math.max(index - 1, 0)),
    pageDown: () =>
      updateFocusedIndex(total, setFocusIndex, (index) => Math.min(index + pageSize, total - 1)),
    pageUp: () =>
      updateFocusedIndex(total, setFocusIndex, (index) => Math.max(index - pageSize, 0)),
    jumpToStart: () => updateFocusedIndex(total, setFocusIndex, () => 0),
    jumpToEnd: () => updateFocusedIndex(total, setFocusIndex, () => total - 1),
    setItemRef,
  };
};
