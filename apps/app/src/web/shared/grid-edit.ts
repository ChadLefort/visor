import { type KeyboardEvent, type RefObject, useRef, useState } from 'react';
import { useDrop, useMove } from 'react-aria';

// Moving and resizing cards on a grid of whole cells, with the pointer, a finger or the arrow keys,
// for any grid: what the grid is and what a card may be are the caller's.

/** A card's place and size on the grid, in cells. */
export type GridBox = { x: number; y: number; w: number; h: number };

/** Its columns, and its rows: none when it grows down without end. */
export type GridShape = { columns: number; rows?: number };

export type GridEditMode = 'move' | 'resize';

/** How far a card moves, or how much it grows, in cells. */
export type CellDelta = { dx: number; dy: number };

/** One cell on screen, in pixels. */
export type CellSize = { width: number; height: number };

/** A grid's box on screen divided into its columns and rows, a pixel each when it has no size. */
export const cellSize = ({ width, height }: CellSize, { columns, rows }: Required<GridShape>) => ({
  width: width / columns || 1,
  height: height / rows || 1,
});

/** How many cells, fractions included, the pointer has moved `x` and `y` pixels across. */
export const cellDelta = ({ x, y }: { x: number; y: number }, cell: CellSize): CellDelta => ({
  dx: x / cell.width,
  dy: y / cell.height,
});

/** The cell under a point measured from the grid's top left. */
export const cellAt = ({ x, y }: { x: number; y: number }, cell: CellSize) => ({
  x: Math.floor(x / cell.width),
  y: Math.floor(y / cell.height),
});

/**
 * A box moved, or grown from its top left, by whole cells. Growing keeps it at least a cell and
 * inside the grid's columns, and its rows when it has an end; the caller's rules come after.
 */
export const stepBox = <Box extends GridBox>(
  box: Box,
  { dx, dy }: CellDelta,
  mode: GridEditMode,
  { columns, rows }: GridShape,
): Box => {
  if (mode === 'move') return { ...box, x: box.x + dx, y: box.y + dy };

  const h = Math.max(1, box.h + dy);

  return {
    ...box,
    w: Math.min(Math.max(1, box.w + dx), columns - box.x),
    h: rows === undefined ? h : Math.min(h, rows - box.y),
  };
};

/** Where a dragged box goes by default: the nearest whole cells, kept to the caller's rules. */
export const snapBox = <Box extends GridBox>(
  box: Box,
  { dx, dy }: CellDelta,
  mode: GridEditMode,
  grid: GridShape,
  clamp: (box: Box) => Box,
) => clamp(stepBox(box, { dx: Math.round(dx), dy: Math.round(dy) }, mode, grid));

// A cell's size on screen: the grid's box divided into its rows unless measured, which a grid
// whose rows have no end needs, since its height can't say.
type GridMeasure =
  | { rows: number; measure?: (grid: HTMLElement) => CellSize }
  | { rows?: undefined; measure: (grid: HTMLElement) => CellSize };

type GridEditOptions<Card extends GridBox> = GridMeasure & {
  columns: number;
  /** A box kept to the grid's own rules, after a key or a drag moved or resized it. */
  clamp: (card: Card) => Card;
  /**
   * Where a dragged card goes from how far the pointer moved in cells, fractions included;
   * `snapBox` by default. The arrow keys always step whole cells through `clamp`.
   */
  place?: (card: Card, delta: CellDelta, mode: GridEditMode) => Card;
  /** A card moved or resized, when a drag is let go or a key steps it. */
  onChange: (card: Card) => void;
  /** What a card dragged from elsewhere carries, and where it was dropped, by cell. */
  drop?: { type: string; onDrop: (text: string, cell: { x: number; y: number }) => void };
};

type Drag<Card> = { card: Card; mode: GridEditMode } & CellDelta;

// The cell's size as the grid draws it now.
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

// A card from elsewhere dropped on the grid, at the cell under the pointer.
const useGridDrop = <Card extends GridBox>(
  grid: RefObject<HTMLDivElement | null>,
  options: GridEditOptions<Card>,
) =>
  useDrop({
    ref: grid,
    getDropOperation: (types) => (options.drop && types.has(options.drop.type) ? 'copy' : 'cancel'),
    onDrop: async ({ items, x, y }) => {
      const { drop } = options;
      const [item] = items;

      if (!drop || item?.kind !== 'text' || !item.types.has(drop.type)) return;

      // Measured as the drop lands, before the card's text is read.
      const cell = cellAt({ x, y }, measureCell(grid.current, options));

      drop.onDrop(await item.getText(drop.type), cell);
    },
  });

/**
 * A grid of cards edited by whole cells. A pointer drag moves or resizes a card, measured from where
 * the drag started; `dragged` is the card as the drag would leave it, to draw while it moves. An
 * arrow key moves a card a cell and Shift with it resizes. Spread `dropProps` and `grid` on the
 * grid's element, and give each card `useGridCard`.
 */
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
    /** The pointer is `x` and `y` pixels from where the drag started. */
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

// A drag of the card, or of its corner, with the pointer or the arrow keys. A pointer drag measures
// from the card as it was when the drag started, since the card shown follows the drag.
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
      if (pointerType === 'keyboard')
        return edit.key(card, shiftKey ? 'resize' : mode, { dx: deltaX, dy: deltaY });

      const { x, y } = start.current;

      start.current = { ...start.current, x: x + deltaX, y: y + deltaY };
      edit.move(start.current.card, mode, start.current);
    },
    onMoveEnd: ({ pointerType }) => {
      if (pointerType !== 'keyboard') edit.end();
    },
  }).moveProps;
};

/**
 * One card's part in `useGridEdit`: the pointer down that drags it and the one that drags its resize
 * corner, which also pick it, and keys that move or resize it, with Delete or Backspace removing it.
 * A key it handles is default prevented; let any other through.
 */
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
