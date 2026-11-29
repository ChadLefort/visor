export type Point = readonly [number, number];

export type GraphDomain = { start: number; end: number; low: number; high: number };

const round = (value: number) => Math.round(value * 10) / 10;

// Monotone cubic interpolation (Fritsch-Carlson) so the curve never overshoots data points.
export const sparkPaths = (
  points: readonly Point[],
  width = 100,
  height = 40,
  domain?: GraphDomain,
) => {
  if (points.length < 2) return undefined;

  const times = points.map(([time]) => time);
  const values = points.map(([, value]) => value);
  const start = domain?.start ?? Math.min(...times);
  const span = (domain?.end ?? Math.max(...times)) - start || 1;
  const low = domain?.low ?? Math.min(...values);
  const range = (domain?.high ?? Math.max(...values)) - low || 1;
  const top = domain ? 0 : height * 0.1;
  const bottom = domain ? height : height * 0.9;

  const xs = points.map(([time]) => ((time - start) / span) * width);
  const ys = points.map(([, value]) => bottom - ((value - low) / range) * (bottom - top));

  const slopes = xs
    .slice(1)
    .map((x, index) => ((ys[index + 1] ?? 0) - (ys[index] ?? 0)) / (x - (xs[index] ?? 0) || 1));

  const tangents = xs.map((_, index) => {
    const before = slopes[index - 1];
    const after = slopes[index];

    if (before === undefined) return after ?? 0;

    if (after === undefined) return before;

    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });

  let line = `M ${round(xs[0] ?? 0)} ${round(ys[0] ?? 0)}`;

  for (let index = 1; index < xs.length; index++) {
    const [x0, x1] = [xs[index - 1] ?? 0, xs[index] ?? 0];
    const [y0, y1] = [ys[index - 1] ?? 0, ys[index] ?? 0];
    const step = (x1 - x0) / 3;

    line += ` C ${round(x0 + step)} ${round(y0 + (tangents[index - 1] ?? 0) * step)} ${round(x1 - step)} ${round(y1 - (tangents[index] ?? 0) * step)} ${round(x1)} ${round(y1)}`;
  }

  return { line, area: `${line} L ${width} ${height} L 0 ${height} Z`, low, high: low + range };
};
