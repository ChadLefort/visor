import { latest, persistedStore } from '@visor/ui/state/persisted';
import { useEffect } from 'react';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

import { observeEach, sizeOf } from './element-size';

const MOST_SHAPES = 24;

export const recentShapes = <T extends { key: string }>(key: string, shape: z.ZodMiniType<T>) => {
  const store = persistedStore<{ shapes: T[] }>({
    key,
    defaults: { shapes: [] },
    schema: z.object({ shapes: z.array(shape) }),
  });

  const remember = (next: T) => {
    const { shapes } = store.getState();
    const earlier = shapes.find((item) => item.key === next.key);
    const merged = { ...earlier, ...next };

    if (shapes[0]?.key === next.key && JSON.stringify(merged) === JSON.stringify(earlier)) return;

    store.setState({
      shapes: [merged, ...shapes.filter((item) => item.key !== next.key)].slice(0, MOST_SHAPES),
    });
  };

  return { store, remember };
};

const HeightsSchema = z.object({
  lists: z.record(z.string(), z.array(z.number().check(z.nonnegative()))),
});

const rememberedHeights = persistedStore<z.infer<typeof HeightsSchema>>({
  key: 'visor:skeletons:heights',
  defaults: { lists: {} },
  schema: HeightsSchema,
});

export const useRememberedHeights = (list: string): readonly number[] | undefined =>
  useStore(rememberedHeights, (state) => state.lists[list]);

export const heightOf = (heights: readonly number[] | undefined, index: number) => {
  const height = heights?.[index];

  return height ? { blockSize: height } : undefined;
};

type RememberOptions = {
  items?: string;
  whole?: boolean;
};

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

      if (JSON.stringify(lists[list]) !== JSON.stringify(heights)) {
        rememberedHeights.setState({ lists: { ...lists, [list]: heights } });
      }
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
