import type { Dot } from '../dither/dither';
import type { Scene } from '../dither/DotCanvas';
import { blend, computerIn, ease, eyeIn, SCREEN } from '../dither/shapes';
import type { Seat } from './split-timeline';

const NARROW = 200;

interface Wire {
  from: number;
  to: number;
  middle: number;
  end: number;
}

const wireIn = (x: number, y: number, wire: Wire, seat: Seat, t: number): Dot | undefined => {
  const along = (x - wire.from) / (wire.to - wire.from);

  if (along < 0 || along > 1) return undefined;

  const away = Math.abs(y - blend(wire.middle, wire.end, ease(along)));

  if (away >= 1) return undefined;

  if (seat.pulse !== undefined && Math.abs(along - seat.pulse) < 0.07) {
    return { light: 1, ink: 'text' };
  }

  if (seat.status !== 'Working') {
    return away < 0.6 && x % 4 === 0 ? { light: 1, ink: 'dim' } : undefined;
  }

  const flow = (((along * 12 - t * 2.4) % 1) + 1) % 1;

  return flow < 0.6 ? { light: 0.9, ink: 'hot' } : undefined;
};

export const splitDots =
  (seats: Seat[], t: number): Scene =>
  (columns, rows) => {
    const wide = columns >= NARROW;
    const radius = wide ? 40 : 15;
    const middle = rows / 2;
    const left = wide ? Math.round(columns * 0.15) : radius + 1;
    const right = Math.round(columns * (wide ? 0.6 : 0.62));
    const gap = rows / seats.length;
    const lift = wide ? 0 : 9;

    const computers = seats.map((seat, index) => ({
      x: right,
      y: Math.round(gap * (index + 0.5)) - lift,
      seed: index + 1,
      written: seat.written,
      busy: seat.status === 'Working',
      t,
    }));

    const busiest = computers.find(({ busy }) => busy) ?? computers[1];

    const eye = {
      x: left,
      y: middle,
      radius,
      gaze: { x: 0.8, y: ((busiest?.y ?? middle) - middle) / rows },
      t,
    };

    return (x, y) => {
      const seen = eyeIn(x, y, eye);

      if (seen) return seen;

      for (const [index, computer] of computers.entries()) {
        const screen = computerIn(x, y, computer);

        if (screen) return screen;

        const seat = seats[index];

        const wire = {
          from: left + radius + 3,
          to: right - SCREEN.across - 3,
          middle,
          end: computer.y,
        };

        const dot = seat && wireIn(x, y, wire, seat, t);

        if (dot) return dot;
      }

      return undefined;
    };
  };
