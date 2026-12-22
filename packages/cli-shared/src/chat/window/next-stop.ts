import type { ScrollBoxRenderable } from '@opentui/core';

type NextStopOptions = { stops: readonly string[]; current?: string; by: 1 | -1 };

const SCROLL_LINES = 2;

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

export const moveToStop = (view: ScrollBoxRenderable, options: NextStopOptions) => {
  const next = nextStop(view, options);

  if (next === undefined) view.scrollBy(options.by * SCROLL_LINES);
  else view.scrollChildIntoView(next);

  return next;
};
