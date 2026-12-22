import type { ScrollBoxRenderable } from '@opentui/core';
import type { RefObject } from 'react';

export const scrollKeys = (
  box: RefObject<ScrollBoxRenderable | null>,
): Record<string, () => void> => {
  const lines = (by: number) => () => box.current?.scrollBy(by);
  const half = (by: number) => () => box.current?.scrollBy(by / 2, 'viewport');

  return {
    j: lines(1),
    down: lines(1),
    k: lines(-1),
    up: lines(-1),
    d: half(1),
    'ctrl+d': half(1),
    u: half(-1),
    'ctrl+u': half(-1),
    g: () => box.current?.scrollTo(0),
    G: () => box.current?.scrollTo(Number.POSITIVE_INFINITY),
  };
};
