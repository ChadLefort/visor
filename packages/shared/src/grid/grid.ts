type Size = { w: number; h: number };

type Spot = { x: number; y: number };

export type GridBox = Spot & Size;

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
