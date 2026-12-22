import { MouseButton } from '@opentui/core';
import type { MouseEvent } from '@opentui/core';

const LEFT: number = MouseButton.LEFT;
const RIGHT: number = MouseButton.RIGHT;

export const press = (run: () => void) => (event: MouseEvent) => {
  // oxlint-disable-next-line visor/comments -- OpenTUI mouse events
  // OpenTUI calls every click on text a drag, so where that drag began tells them apart.
  const from = event.isDragging ? event.target?.ctx.getSelection()?.anchor : undefined;
  const moved = from && (from.x !== event.x || from.y !== event.y);

  if (event.button !== LEFT || moved) return;

  event.stopPropagation();
  run();
};

export const rightPress = (run: () => void) => (event: MouseEvent) => {
  if (event.button !== RIGHT) return;

  event.stopPropagation();
  run();
};
