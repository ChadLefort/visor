import type { DiffRenderable, ScrollBoxRenderable } from '@opentui/core';
import type { RefObject } from 'react';

import { drawnLines } from './drawn-lines';

export const within = (low: number, value: number, high: number) =>
  Math.max(low, Math.min(value, high));

export type DrawnPieces = Map<number, DiffRenderable>;

export type DiffPlace = {
  box: RefObject<ScrollBoxRenderable | null>;
  pieces: RefObject<DrawnPieces>;
};

export const diffWindow = ({ box, pieces }: DiffPlace) => {
  const drawn = () =>
    [...pieces.current]
      .toSorted(([one], [two]) => one - two)
      .flatMap(([start, diff]) =>
        drawnLines(diff).map((line, row) => ({ line: start + line, y: diff.y + row })),
      );

  return {
    reveal: (line: number) => {
      const view = box.current;
      const rows = drawn().filter((row) => row.line === line);
      const [first] = rows;
      const last = rows.at(-1);

      if (!view || !first || !last) return;

      const lowest = Math.max(0, last.y - view.content.y - view.viewport.height + 1);
      const highest = line === 0 ? lowest : first.y - view.content.y;

      if (highest < view.scrollTop) view.scrollTo(highest);
      else if (lowest > view.scrollTop) view.scrollTo(lowest);
    },
    nearest: (line: number) => {
      const view = box.current;

      if (!view) return line;

      const { y, height } = view.viewport;
      const seen = drawn().filter((row) => row.y >= y && row.y < y + height);

      return within(seen[0]?.line ?? line, line, seen.at(-1)?.line ?? line);
    },
    half: () => Math.max(1, Math.floor((box.current?.viewport.height ?? 2) / 2)),
    lineAt: (y: number) => drawn().find((row) => row.y === y)?.line,
  };
};
