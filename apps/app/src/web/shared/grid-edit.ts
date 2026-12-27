import { stepBox } from '@visor/shared/grid/grid';
import type { CellDelta, GridBox, GridEditMode, GridShape } from '@visor/shared/grid/grid';
import { useRef, useState } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import { useDrop, useMove } from 'react-aria';

type CellSize = { width: number; height: number };

const cellSize = ({ width, height }: CellSize, { columns, rows }: Required<GridShape>) => ({
  width: width / columns || 1,
  height: height / rows || 1,
});

const cellDelta = ({ x, y }: { x: number; y: number }, cell: CellSize): CellDelta => ({
  dx: x / cell.width,
  dy: y / cell.height,
});

const cellAt = ({ x, y }: { x: number; y: number }, cell: CellSize) => ({
  x: Math.floor(x / cell.width),
  y: Math.floor(y / cell.height),
});

const snapBox = <Box extends GridBox>(
  box: Box,
  { dx, dy }: CellDelta,
  mode: GridEditMode,
  grid: GridShape,
  clamp: (box: Box) => Box,
) => clamp(stepBox(box, { dx: Math.round(dx), dy: Math.round(dy) }, mode, grid));

type GridMeasure =
  | { rows: number; measure?: (grid: HTMLElement) => CellSize }
  | { rows?: undefined; measure: (grid: HTMLElement) => CellSize };

type GridEditOptions<Card extends GridBox> = GridMeasure & {
  columns: number;
  clamp: (card: Card) => Card;
  place?: (card: Card, delta: CellDelta, mode: GridEditMode) => Card;
  onChange: (card: Card) => void;
  drop?: { type: string; onDrop: (text: string, cell: { x: number; y: number }) => void };
};

type Drag<Card> = { card: Card; mode: GridEditMode } & CellDelta;

const measureCell = <Card extends GridBox>(
  grid: HTMLElement | null,
  options: GridEditOptions<Card>,
): CellSize => {
  if (!grid) return { width: 1, height: 1 };

  if (options.rows === undefined) return options.measure(grid);

  return (
    options.measure?.(grid) ??
    cellSize(grid.getBoundingClientRect(), { columns: options.columns, rows: options.rows })
  );
};

const useGridDrop = <Card extends GridBox>(
  grid: RefObject<HTMLDivElement | null>,
  options: GridEditOptions<Card>,
) =>
  useDrop({
    ref: grid,
    getDropOperation: (types) => (options.drop && types.has(options.drop.type) ? 'copy' : 'cancel'),
    onDrop: ({ items, x, y }) => {
      const { drop } = options;
      const [item] = items;

      if (!drop || item?.kind !== 'text' || !item.types.has(drop.type)) return;

      const cell = cellAt({ x, y }, measureCell(grid.current, options));

      void item.getText(drop.type).then((text) => drop.onDrop(text, cell));
    },
  });

export const useGridEdit = <Card extends GridBox>(options: GridEditOptions<Card>) => {
  const grid = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag<Card>>();
  const { clamp, place, onChange } = options;

  const dragged =
    drag &&
    (place
      ? place(drag.card, drag, drag.mode)
      : snapBox(drag.card, drag, drag.mode, options, clamp));

  const handlers = {
    move: (card: Card, mode: GridEditMode, offset: { x: number; y: number }) =>
      setDrag({ card, mode, ...cellDelta(offset, measureCell(grid.current, options)) }),
    end: () => {
      if (dragged) onChange(dragged);

      setDrag(undefined);
    },
    key: (card: Card, mode: GridEditMode, delta: CellDelta) =>
      onChange(clamp(stepBox(card, delta, mode, options))),
  };

  const { dropProps, isDropTarget } = useGridDrop(grid, options);

  return { grid, dragged, handlers, dropProps, isDropTarget };
};

type GridHandlers<Card extends GridBox> = ReturnType<typeof useGridEdit<Card>>['handlers'];

const useCardMove = <Card extends GridBox>(
  card: Card,
  mode: GridEditMode,
  edit: GridHandlers<Card>,
  onPick: () => void,
) => {
  const start = useRef({ card, x: 0, y: 0 });

  return useMove({
    onMoveStart: ({ pointerType }) => {
      start.current = { card, x: 0, y: 0 };

      if (pointerType !== 'keyboard') onPick();
    },
    onMove: ({ pointerType, deltaX, deltaY, shiftKey }) => {
      if (pointerType === 'keyboard') {
        return edit.key(card, shiftKey ? 'resize' : mode, { dx: deltaX, dy: deltaY });
      }

      const { x, y } = start.current;

      start.current = { ...start.current, x: x + deltaX, y: y + deltaY };
      edit.move(start.current.card, mode, start.current);
    },
    onMoveEnd: ({ pointerType }) => {
      if (pointerType !== 'keyboard') edit.end();
    },
  }).moveProps;
};

export const useGridCard = <Card extends GridBox>(
  card: Card,
  edit: GridHandlers<Card>,
  { onPick, onRemove }: { onPick: () => void; onRemove: () => void },
) => {
  const move = useCardMove(card, 'move', edit, onPick);
  const resize = useCardMove(card, 'resize', edit, onPick);

  return {
    onPointerDown: move.onPointerDown,
    onResizePointerDown: resize.onPointerDown,
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        onRemove();

        return;
      }

      move.onKeyDown?.(event);
    },
  };
};
