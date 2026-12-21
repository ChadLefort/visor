type Size = { w: number; h: number };

type Spot = { x: number; y: number };

export type GridBox = Spot & Size;

export type GridShape = { columns: number; rows?: number };

export type GridEditMode = 'move' | 'resize';

export type CellDelta = { dx: number; dy: number };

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

export const overlaps = (a: GridBox, b: GridBox) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export const overlapping = (cards: readonly (GridBox & { id: string })[]) =>
  new Set(
    cards.flatMap((card) =>
      cards.some((other) => other.id !== card.id && overlaps(card, other)) ? [card.id] : [],
    ),
  );

export const freeSpot = (
  taken: readonly GridBox[],
  { w, h }: Size,
  grid: { columns: number; rows: number },
  from: Spot,
) => {
  for (let y = from.y; y + h <= grid.rows; y++) {
    for (let x = y === from.y ? from.x : 0; x + w <= grid.columns; x++) {
      if (!taken.some((box) => overlaps(box, { x, y, w, h }))) return { x, y };
    }
  }

  return undefined;
};
