import { createKeyReader, useKeybindings } from '@visor/ui/keys/keymap';
import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react';
import { useMove } from 'react-aria';

/** The room the main column keeps beside the navigation sidebar. */
export const MAIN_ROOM = 480;

/** The room a conversation keeps beside its details column or a side pane. */
export const CONVERSATION_ROOM = 420;

/** How far one press of a resize key moves a divider. */
const STEP = 24;

type DividerKeysOptions = {
  /** 1 for a divider on the pane's end edge, like the navigation sidebar's; -1 on its start edge. */
  direction: 1 | -1;
  /** The width as the key's pressed. */
  width: () => number;
  min: number;
  max: number;
  resize: (width: number) => void;
};

/** A divider's keys from the live keymap: step it either way, or take it to either end. */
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
  /** As a drag starts and ends. */
  onDragChange?: (dragging: boolean) => void;
  /**
   * From the press until the pointer lifts. A native view, like the browser's page, would swallow
   * the pointer, even the first move before a drag starts, so it lets clicks through meanwhile.
   */
  passThrough?: (on: boolean) => void;
};

/**
 * A divider's pointer drag, through React Aria's `useMove`. Its keys come from the keymap instead,
 * so the owner's bindings apply.
 */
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
