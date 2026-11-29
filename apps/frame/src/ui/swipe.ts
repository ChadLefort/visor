import { useRef } from 'react';
import type { PointerEvent } from 'react';

const SWIPE_PX = 60;

const swipeDirection = (dx: number, dy: number): 1 | -1 | undefined => {
  if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return undefined;

  return dx < 0 ? 1 : -1;
};

export const useSwipe = (
  onSwipe: (direction: 1 | -1) => void,
  starts?: (event: PointerEvent) => boolean,
) => {
  const start = useRef<{ id: number; x: number; y: number }>(undefined);

  return {
    onPointerDown: (event: PointerEvent) => {
      start.current =
        event.isPrimary && starts?.(event) !== false
          ? { id: event.pointerId, x: event.clientX, y: event.clientY }
          : undefined;
    },
    onPointerUp: (event: PointerEvent) => {
      const from = start.current;

      start.current = undefined;

      if (!from || from.id !== event.pointerId) return;

      const direction = swipeDirection(event.clientX - from.x, event.clientY - from.y);

      if (direction) onSwipe(direction);
    },
    onPointerCancel: () => {
      start.current = undefined;
    },
  };
};
