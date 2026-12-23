import { clamp, speckle } from '@visor/brand/dither/grid';

import type { Scene } from '../dither/DotCanvas';
import type { Ink } from '../dither/inks';
import { blend, ease, eyeIn } from '../dither/shapes';
import type { Moment } from './features-timeline';

const DOTS = 1900;
const ICON = 24;
const STROKE = 1.8;
const FLIGHT = 0.75;
const LATEST = 0.4;

interface Spot {
  x: number;
  y: number;
  ink: Ink;
}

const around = (spots: Spot[]) =>
  spots.toSorted((one, other) => Math.atan2(one.y, one.x) - Math.atan2(other.y, other.x));

const eyeSpots = () => {
  const lit: Spot[] = [];
  const radius = 44;

  for (let at = 0; lit.length < DOTS; at++) {
    const x = (speckle(at, 3) * 2 - 1) * radius;
    const y = (speckle(7, at) * 2 - 1) * radius;
    const dot = eyeIn(x, y, { x: 0, y: 0, radius, gaze: { x: 0, y: 0 }, t: 0 });

    if (dot && dot.light > speckle(at, at)) lit.push({ x: x / 100, y: y / 100, ink: dot.ink });
  }

  return around(lit);
};

const STEP = 0.4;

const walkerOf = (line: SVGGeometryElement, length: number) => {
  const steps = Math.max(1, Math.ceil(length / STEP));

  const points = Array.from({ length: steps + 1 }, (_, step) =>
    line.getPointAtLength((step / steps) * length),
  );

  return (share: number) => {
    const step = Math.min(steps - 1, Math.floor(share * steps));
    const [start, end] = [points[step], points[step + 1]];

    if (!start || !end) return { x: 0, y: 0 };

    const past = share * steps - step;

    return { x: blend(start.x, end.x, past), y: blend(start.y, end.y, past) };
  };
};

const spotsOf = (icon: SVGElement) => {
  const lines = [
    ...icon.querySelectorAll<SVGGeometryElement>(
      'path, line, circle, rect, ellipse, polyline, polygon',
    ),
  ];

  const lengths = lines.map((line) => line.getTotalLength());
  const total = lengths.reduce((sum, length) => sum + length, 0);

  const spots = lines.flatMap((line, index) => {
    const length = lengths[index] ?? 0;
    const count = Math.ceil((length / total) * DOTS);
    const pointAt = walkerOf(line, length);

    return Array.from({ length: count }, (_, at): Spot => {
      const { x, y } = pointAt((at + 0.5) / count);
      const spread = Math.sqrt(speckle(at, index + 1)) * (STROKE / 2);
      const turn = speckle(index + 5, at) * Math.PI * 2;

      return {
        x: (x + Math.cos(turn) * spread) / ICON - 0.5,
        y: (y + Math.sin(turn) * spread) / ICON - 0.5,
        ink: speckle(at, index + 9) < 0.22 ? 'accent' : 'text',
      };
    });
  });

  return around(spots.slice(0, DOTS));
};

export const swarm = (icons: SVGElement[]) => {
  const shapes = new Map<number, Spot[]>();

  const shapeAt = (index: number) => {
    const icon = icons[index];
    const shape = shapes.get(index) ?? (icon ? spotsOf(icon) : eyeSpots());

    shapes.set(index, shape);

    return shape;
  };

  return ({ from, to, elapsed }: Moment): Scene =>
    (columns, rows) => {
      const [leaving, forming] = [shapeAt(from), shapeAt(to)];
      const size = Math.min(columns, rows) * 0.86;
      const inks = new Map<number, Ink>();

      for (let dot = 0; dot < DOTS; dot++) {
        const [start, end] = [leaving[dot % leaving.length], forming[dot % forming.length]];

        if (!start || !end) continue;

        const share = ease(clamp((elapsed - speckle(dot, 2) * LATEST) / FLIGHT));
        const loose = Math.sin(share * Math.PI) * (0.05 + speckle(2, dot) * 0.16);
        const turn = speckle(dot, dot) * Math.PI * 2;

        const x = Math.round(
          columns / 2 + (blend(start.x, end.x, share) + Math.cos(turn) * loose) * size,
        );

        const y = Math.round(
          rows / 2 + (blend(start.y, end.y, share) + Math.sin(turn) * loose) * size,
        );

        if (x >= 0 && x < columns) inks.set(y * columns + x, share < 0.5 ? start.ink : end.ink);
      }

      return (x, y) => {
        const ink = inks.get(y * columns + x);

        return ink && { light: 1, ink };
      };
    };
};
