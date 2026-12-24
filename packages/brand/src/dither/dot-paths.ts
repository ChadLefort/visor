type Dot = { ink: 'accent' | 'dim'; strength: number };

export type DotField = {
  columns: number;
  rows: number;
  at: (x: number, y: number) => Dot | undefined;
};

export const dotPaths = ({ columns, rows, at }: DotField) => {
  const paths = new Map<string, Dot & { d: string }>();

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const dot = at(x, y);

      if (dot) {
        const strength = Number(dot.strength.toFixed(2));
        const key = `${dot.ink} ${strength}`;

        paths.set(key, { ...dot, strength, d: `${paths.get(key)?.d ?? ''}M${x} ${y}h1` });
      }
    }
  }

  return [...paths.values()];
};
