import type { BoxRenderable, ScrollBoxRenderable } from '@opentui/core';
import { useCallback, useEffect, useRef } from 'react';

type UseScrollNavigationOptions = {
  total: number;
  focusIndex: number;
  setFocusIndex: (updater: (i: number) => number) => void;
};

type UseScrollNavigationResult = {
  scrollboxRef: React.RefObject<ScrollBoxRenderable | null>;
  focusNext: () => void;
  focusPrev: () => void;
  pageDown: () => void;
  pageUp: () => void;
  jumpToStart: () => void;
  jumpToEnd: () => void;
  setItemRef: (index: number, el: BoxRenderable | null) => void;
};

const halfPage = (scrollbox: ScrollBoxRenderable | null) =>
  Math.max(1, Math.floor((scrollbox?.viewport.height ?? 0) / 2));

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
}: UseScrollNavigationOptions): UseScrollNavigationResult => {
  const scrollboxRef = useRef<ScrollBoxRenderable>(null);
  const itemRefs = useRef<(BoxRenderable | null)[]>([]);

  const setItemRef = useCallback((index: number, el: BoxRenderable | null) => {
    itemRefs.current[index] = el;
  }, []);

  useEffect(() => {
    scrollToFocusedItem(scrollboxRef.current, itemRefs.current[focusIndex], focusIndex);
  }, [focusIndex]);

  return {
    scrollboxRef,
    focusNext: () =>
      updateFocusedIndex(total, setFocusIndex, (index) => Math.min(index + 1, total - 1)),
    focusPrev: () => updateFocusedIndex(total, setFocusIndex, (index) => Math.max(index - 1, 0)),
    pageDown: () => {
      const step = halfPage(scrollboxRef.current);

      updateFocusedIndex(total, setFocusIndex, (index) => Math.min(index + step, total - 1));
    },
    pageUp: () => {
      const step = halfPage(scrollboxRef.current);

      updateFocusedIndex(total, setFocusIndex, (index) => Math.max(index - step, 0));
    },
    jumpToStart: () => updateFocusedIndex(total, setFocusIndex, () => 0),
    jumpToEnd: () => updateFocusedIndex(total, setFocusIndex, () => total - 1),
    setItemRef,
  };
};
