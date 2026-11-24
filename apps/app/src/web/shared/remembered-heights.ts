import { isRecordOf, latest, persistedStore } from '@visor/ui/state/persisted';
import { useEffect } from 'react';
import { useStore } from 'zustand';

import { isHeights, observeEach, sizeOf } from './element-size';

// How tall each row of a list was when it last showed on this device, by list, so the next visit's
// bones are as tall as the rows that replace them: rows whose words wrap, like a long path on a
// phone, or whose parts come and go, like a card's lines.

type Heights = { lists: Record<string, number[]> };

const rememberedHeights = persistedStore<Heights>({
  key: 'visor:skeletons:heights',
  defaults: { lists: {} },
  accept: (value): value is Heights =>
    typeof value === 'object' &&
    value !== null &&
    'lists' in value &&
    isRecordOf(value.lists, isHeights),
});

export const useRememberedHeights = (list: string): readonly number[] | undefined =>
  useStore(rememberedHeights, (state) => state.lists[list]);

export const heightOf = (heights: readonly number[] | undefined, index: number) => {
  const height = heights?.[index];

  return height ? { blockSize: height } : undefined;
};

type RememberOptions = {
  items?: string;
  /** `element` is the one row, like a paragraph whose long path wraps. */
  whole?: boolean;
};

/**
 * Keeps how tall each row of `list` is once `element` shows, and again whenever a row comes, goes
 * or changes height, like when the web font lands. Give it the list only once its rows are the
 * real ones: nothing is kept while it's null.
 */
export const useRememberHeights = (
  list: string,
  element: HTMLElement | null,
  { items, whole = false }: RememberOptions = {},
) => {
  useEffect(() => {
    if (!element) return;

    const measured = () => {
      if (whole) return [element];

      return items ? [...element.querySelectorAll(items)] : [...element.children];
    };

    const keep = () => {
      const heights = measured().map((row) => sizeOf(row));
      const { lists } = latest(rememberedHeights);

      if (JSON.stringify(lists[list]) !== JSON.stringify(heights))
        rememberedHeights.setState({ lists: { ...lists, [list]: heights } });
    };

    const resized = new ResizeObserver(keep);

    // Rows can arrive after the list does, as a collection's do, so each new one is watched too.
    const watch = () => {
      observeEach(resized, measured());
      keep();
    };

    const changed = new MutationObserver(watch);

    changed.observe(element, { childList: true, subtree: !whole });
    watch();

    return () => {
      changed.disconnect();
      resized.disconnect();
    };
  }, [list, element, items, whole]);
};
