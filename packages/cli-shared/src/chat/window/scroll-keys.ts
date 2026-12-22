import type { ScrollBoxRenderable } from '@opentui/core';
import type { RefObject } from 'react';

export const scrollKeys = (
  box: RefObject<ScrollBoxRenderable | null>,
): Record<string, () => void> => {
  const lines = (by: number) => () => box.current?.scrollBy(by);
  const pages = (by: number) => () => box.current?.scrollBy(by, 'viewport');

  return {
    j: lines(1),
    down: lines(1),
    k: lines(-1),
    up: lines(-1),
    d: pages(0.5),
    'ctrl+d': pages(0.5),
    u: pages(-0.5),
    'ctrl+u': pages(-0.5),
    pagedown: pages(1),
    pageup: pages(-1),
    g: () => box.current?.scrollTo(0),
    G: () => box.current?.scrollTo(box.current.scrollHeight),
  };
};
