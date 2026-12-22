import type { ScrollBoxRenderable } from '@opentui/core';

type NextStopOptions = { stops: readonly string[]; current?: string; by: 1 | -1 };

export const nextStop = (
  { content, viewport }: ScrollBoxRenderable,
  { stops, current, by }: NextStopOptions,
) => {
  const isAhead = (id: string) => {
    const child = content.findDescendantById(id);

    if (!child) return false;

    return by > 0 ? child.y >= viewport.y + viewport.height : child.y < viewport.y;
  };

  const at = current === undefined ? -1 : stops.indexOf(current);
  const next = current !== undefined && isAhead(current) ? current : stops[at + by];

  return next !== undefined && !isAhead(next) ? next : undefined;
};
