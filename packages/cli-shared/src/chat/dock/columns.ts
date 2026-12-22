const GAP = 3;
const WIDEST = 34;

export const columnWidths = (rows: readonly (readonly string[])[], room: number) => {
  const count = Math.max(0, ...rows.map((cells) => cells.length));

  const widths = Array.from({ length: count }, (_, column) => {
    const sized = rows.filter(({ length }) => length === count || column < length - 1);

    return (
      Math.min(WIDEST, Math.max(...sized.map((cells) => Bun.stringWidth(cells[column] ?? '')))) +
      GAP
    );
  });

  while (widths.length > 2 && widths.reduce((sum, width) => sum + width, 0) > room) widths.pop();

  return widths;
};

export const inColumn = (text: string, width: number) => {
  const shown = Bun.stringWidth(text) > width - GAP ? `${text.slice(0, width - GAP - 1)}…` : text;

  return shown + ' '.repeat(Math.max(0, width - Bun.stringWidth(shown)));
};
