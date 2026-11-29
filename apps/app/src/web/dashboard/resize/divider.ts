import { createKeyReader, useKeybindings } from '@visor/ui/keys/keymap';
import { useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { useMove } from 'react-aria';

export const MAIN_ROOM = 480;

export const CONVERSATION_ROOM = 420;

const STEP = 24;

type DividerKeysOptions = {
  direction: 1 | -1;
  width: () => number;
  min: number;
  max: number;
  resize: (width: number) => void;
};

export const useDividerKeys = ({ direction, width, min, max, resize }: DividerKeysOptions) => {
  const [keyReader] = useState(() =>
    createKeyReader(['resize.left', 'resize.right', 'resize.minimum', 'resize.maximum']),
  );

  useKeybindings();

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const action = keyReader(event);

    if (!action) return;

    event.preventDefault();
    event.stopPropagation();

    if (action === 'pending') return;

    const widths = {
      'resize.left': width() - direction * STEP,
      'resize.right': width() + direction * STEP,
      'resize.minimum': min,
      'resize.maximum': max,
    };

    resize(widths[action]);
  };

  return { onKeyDown, onBlur: () => keyReader.reset() };
};

type DividerDragOptions = Pick<DividerKeysOptions, 'direction' | 'width' | 'resize'> & {
  onDragChange?: (dragging: boolean) => void;
  /**
   * From the press until the pointer lifts. A native view, like the browser's page, would swallow
   * the pointer, even the first move before a drag starts, so it lets clicks through meanwhile.
   */
  passThrough?: (on: boolean) => void;
};

export const useDividerDrag = ({
  direction,
  width,
  resize,
  onDragChange,
  passThrough,
}: DividerDragOptions) => {
  const drag = useRef<{ width: number; moved: number }>(undefined);
  const [dragging, setDragging] = useState(false);

  const { moveProps } = useMove({
    onMoveStart: ({ pointerType }) => {
      if (pointerType === 'keyboard') return;

      drag.current = { width: width(), moved: 0 };
      setDragging(true);
      onDragChange?.(true);
    },
    onMove: ({ deltaX }) => {
      if (!drag.current) return;

      drag.current.moved += deltaX;
      resize(drag.current.width + direction * drag.current.moved);
    },
    onMoveEnd: () => {
      if (!drag.current) return;

      drag.current = undefined;
      setDragging(false);
      onDragChange?.(false);
    },
  });

  return {
    dragging,
    events: {
      ...moveProps,
      onKeyDown: undefined,
      // useMove keeps the pointer from focusing it; focused, the keys step it on from there.
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        event.currentTarget.focus();
        moveProps.onPointerDown?.(event);

        if (!passThrough || event.button !== 0) return;

        passThrough(true);

        const release = () => {
          window.removeEventListener('pointerup', release);
          window.removeEventListener('pointercancel', release);
          passThrough(false);
        };

        window.addEventListener('pointerup', release);
        window.addEventListener('pointercancel', release);
      },
    },
  };
};
