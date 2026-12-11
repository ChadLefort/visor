import type { Placement } from '@visor/shared/order/order';
import type { ContextMenuItem } from '@visor/ui/context-menu/ContextMenu';
import { matchesAction } from '@visor/ui/keys/keymap';
import { coarsePointer } from '@visor/ui/responsive/media-query';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { isTextDropItem, useDrag, useDrop } from 'react-aria-components';
import type { DropItem } from 'react-aria-components';

export type Step = (by: -1 | 1) => (() => void) | undefined;

export type DragOrder = {
  landing: (target: string) => Placement | undefined;
  drop: (id: string, target: string) => void;
  setDragging: (id: string | undefined) => void;
};

export const droppedText = async (items: readonly DropItem[], type: string) => {
  const [item] = items.filter(isTextDropItem);

  return item?.types.has(type) ? item.getText(type) : undefined;
};

export const useOrderDrag = <E extends HTMLElement = HTMLElement>(
  type: string,
  id: string,
  order: DragOrder | undefined,
) => {
  const ref = useRef<E>(null);

  const { dragProps, isDragging } = useDrag({
    isDisabled: !order || coarsePointer(),
    hasDragButton: true,
    getItems: () => [{ [type]: id }],
    onDragStart: () => order?.setDragging(id),
    onDragEnd: () => order?.setDragging(undefined),
  });

  const landing = order?.landing(id);

  // oxlint-disable-next-line visor/comments -- React Aria's useDrop keeps a drag from targets around it
  // Off unless this one can take the drag, so a drag over it can still land on the group it sits in.
  const { dropProps, isDropTarget } = useDrop({
    ref,
    isDisabled: !landing,
    getDropOperation: (types) => (types.has(type) ? 'move' : 'cancel'),
    onDrop: ({ items }) => {
      void droppedText(items, type).then((dropped) => {
        if (dropped !== undefined) order?.drop(dropped, id);
      });
    },
  });

  return {
    ref,
    dragProps,
    dropProps,
    isDragging,
    landing: isDropTarget ? landing?.place : undefined,
  };
};

export const useMoveKeys = (shown: string) => {
  const moved = useRef<HTMLElement>(null);

  // oxlint-disable-next-line visor/comments -- React re-inserts a moved element, which blurs it
  // React moves an element by inserting it again, which takes focus off it.
  useLayoutEffect(() => {
    moved.current?.focus();
    moved.current = null;
  }, [shown]);

  return (event: KeyboardEvent<HTMLElement>, step: Step) => {
    const up = matchesAction(event, 'list.move-up');

    if (!up && !matchesAction(event, 'list.move-down')) return;

    const move = step(up ? -1 : 1);

    if (!move || !(event.target instanceof HTMLElement)) return;

    event.preventDefault();
    event.stopPropagation();
    moved.current = event.target;
    move();
  };
};

export const moveMenuItems = (step: Step | undefined): ContextMenuItem[] => {
  const up = step?.(-1);
  const down = step?.(1);

  return [
    ...(up ? [{ id: 'up', label: 'Move up', icon: ArrowUp, onAction: up }] : []),
    ...(down ? [{ id: 'down', label: 'Move down', icon: ArrowDown, onAction: down }] : []),
  ];
};
