import { SIDEBAR_LIMITS, treeWidthOf } from '@visor/shared/appearance/sidebar-widths';
import { useRef, useState } from 'react';
import type { FC, KeyboardEvent, PointerEvent } from 'react';

type Divider = {
  label: string;
  min: number;
  max: number;
  axis: 'x' | 'y';
  perPixel: () => number;
};

const FILE_TREE: Divider = {
  label: 'Resize file tree',
  min: treeWidthOf(SIDEBAR_LIMITS.navigation.min),
  max: treeWidthOf(SIDEBAR_LIMITS.navigation.max),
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
  divider?: Divider;
};

const keyStep = (axis: Divider['axis'], key: string) =>
  (KEY_STEPS[axis] as Record<string, number>)[key];

const placeOn = (axis: Divider['axis'], { clientX, clientY }: PointerEvent<HTMLDivElement>) =>
  axis === 'x' ? clientX : clientY;

const useDividerResize = ({ width, onResize, onResizeEnd, divider }: Required<TreeResizeProps>) => {
  const drag = useRef<{ x: number; width: number; moved: boolean }>(undefined);
  const [dragging, setDragging] = useState(false);
  const { min, max, axis, perPixel } = divider;

  const clamp = (next: number) => Math.min(Math.max(next, min), max);

  const end = () => {
    if (!drag.current) return;

    const moved = drag.current.moved;

    drag.current = undefined;
    setDragging(false);

    if (moved) onResizeEnd();
  };

  return {
    dragging,
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      drag.current = { x: placeOn(axis, event), width, moved: false };
      setDragging(true);
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      const at = placeOn(axis, event);

      if (!drag.current || (!drag.current.moved && at === drag.current.x)) return;

      drag.current.moved = true;
      onResize(clamp(drag.current.width + (at - drag.current.x) * perPixel()));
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
