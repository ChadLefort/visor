import { clampSidebarWidth, SIDEBAR_LIMITS } from '@visor/shared/appearance/sidebar-widths';
import { type FC, type KeyboardEvent, type PointerEvent, useRef, useState } from 'react';

const clampWidth = (width: number) => clampSidebarWidth('navigation', width + 60) - 60;

/** What a divider is called and where it goes. A pixel counts for `perPixel` of what it measures. */
type Divider = {
  label: string;
  min: number;
  max: number;
  axis: 'x' | 'y';
  perPixel: () => number;
};

const FILE_TREE: Divider = {
  label: 'Resize file tree',
  min: SIDEBAR_LIMITS.navigation.min - 60,
  max: SIDEBAR_LIMITS.navigation.max - 60,
  axis: 'x',
  perPixel: () => 1,
};

const KEY_STEPS = {
  x: { ArrowLeft: -24, ArrowRight: 24 },
  y: { ArrowUp: -24, ArrowDown: 24 },
} as const;

type TreeResizeProps = {
  width: number;
  onResize: (width: number) => void;
  onResizeEnd: () => void;
  /** Anything other than the file tree's own. */
  divider?: Divider;
};

const keyStep = (axis: Divider['axis'], key: string) =>
  (KEY_STEPS[axis] as Record<string, number>)[key];

const placeOn = (axis: Divider['axis'], { clientX, clientY }: PointerEvent<HTMLDivElement>) =>
  axis === 'x' ? clientX : clientY;

const useDividerResize = ({
  width,
  onResize,
  onResizeEnd,
  divider = FILE_TREE,
}: TreeResizeProps) => {
  const drag = useRef<{ x: number; width: number; moved: boolean }>(undefined);
  const [dragging, setDragging] = useState(false);
  const { min, max, axis, perPixel } = divider;

  const clamp = (next: number) =>
    divider === FILE_TREE ? clampWidth(next) : Math.min(Math.max(next, min), max);

  const place = (event: PointerEvent<HTMLDivElement>) => placeOn(axis, event);

  const end = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;

    const moved = drag.current.moved;

    drag.current = undefined;
    setDragging(false);

    if (moved) onResizeEnd();

    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return {
    dragging,
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      drag.current = { x: place(event), width, moved: false };
      setDragging(true);
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      if (!drag.current || (!drag.current.moved && place(event) === drag.current.x)) return;

      drag.current.moved = true;
      onResize(clamp(drag.current.width + (place(event) - drag.current.x) * perPixel()));
    },
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
      const step = keyStep(axis, event.key);

      if (!step) return;

      event.preventDefault();
      onResize(clamp(width + step * perPixel()));
      onResizeEnd();
    },
  };
};

export const TreeResize: FC<TreeResizeProps> = ({
  width,
  onResize,
  onResizeEnd,
  divider = FILE_TREE,
}) => {
  const { dragging, ...events } = useDividerResize({ width, onResize, onResizeEnd, divider });
  const { label, min, max, axis } = divider;

  return (
    <div
      className="diff-tree-resize"
      role="separator"
      aria-label={label}
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-valuenow={Math.round(width)}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      data-axis={axis}
      data-dragging={dragging || undefined}
      {...events}
    />
  );
};
