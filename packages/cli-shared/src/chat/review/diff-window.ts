import type { DiffRenderable, ScrollBoxRenderable } from '@opentui/core';
import type { RefObject } from 'react';

import { drawnLines } from './drawn-lines';

export const within = (low: number, value: number, high: number) =>
  Math.max(low, Math.min(value, high));

export type DiffPlace = {
  box: RefObject<ScrollBoxRenderable | null>;
  diff: RefObject<DiffRenderable | null>;
};

export const diffWindow = ({ box, diff }: DiffPlace) => {
  const drawn = () => (diff.current ? drawnLines(diff.current) : []);

  const above = () => (diff.current?.y ?? 0) - (box.current?.content.y ?? 0);

  return {
    reveal: (line: number) => {
      const view = box.current;
      const top = drawn().indexOf(line) + above();
      const bottom = drawn().lastIndexOf(line) + above();

      if (!view || !drawn().includes(line)) return;

      const lowest = Math.max(0, bottom - view.viewport.height + 1);
      const highest = line === 0 ? lowest : top;

      if (highest < view.scrollTop) view.scrollTo(highest);
      else if (lowest > view.scrollTop) view.scrollTo(lowest);
    },
    nearest: (line: number) => {
      const view = box.current;
      const rows = drawn();

      if (!view || !rows.length) return line;

      const first = view.scrollTop - above();
      const rowAt = (row: number) => rows[within(0, row, rows.length - 1)] ?? line;

      return within(rowAt(first), line, rowAt(first + view.viewport.height - 1));
    },
    half: () => Math.max(1, Math.floor((box.current?.viewport.height ?? 2) / 2)),
    lineAt: (y: number) => (diff.current ? drawn()[y - diff.current.y] : undefined),
  };
};
