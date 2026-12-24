import { speckle } from '@visor/brand/dither/grid';

import type { Dot } from '../dither/dither';
import type { Scene } from '../dither/DotCanvas';
import type { Ink } from '../dither/inks';
import { eyeIn } from '../dither/shapes';
import type { linkedAt, Page } from './linked-timeline';

type Linked = ReturnType<typeof linkedAt>;

const NARROW = 200;
const CARD = { across: 20, down: 13 };
const EYE = 19;
const LABEL = 15;

const cardIn = (
  u: number,
  v: number,
  ink: Ink,
  on: boolean,
  drawn: (u: number, v: number) => Ink | undefined,
): Dot | undefined => {
  const [across, down] = [Math.abs(u), Math.abs(v)];

  if (across > CARD.across || down > CARD.down) return undefined;

  if (across > CARD.across - 2 || down > CARD.down - 2) {
    return { light: on ? 1 : 0.5, ink: on ? ink : 'dim' };
  }

  const mark = drawn(u, v);

  return mark ? { light: 1, ink: mark } : { light: 0.03, ink };
};

const ticketIn = (u: number, v: number): Ink | undefined => {
  if (u <= -14) return undefined;

  if (v === -5 && u < 6) return 'text';

  return (v === 0 && u < 13) || (v === 5 && u < 2) ? 'blue' : undefined;
};

const COMMITS = [
  [-7, -6],
  [-7, 6],
  [7, 6],
] as const;

const pullIn = (u: number, v: number): Ink | undefined => {
  if (COMMITS.some(([x, y]) => Math.hypot(u - x, v - y) < 3.2)) return 'green';

  const stem = u === -7 && Math.abs(v) < 6;
  const branch = (u === 7 && v > -7 && v < 6) || (v === -6 && u > -4 && u < 8);

  return stem || branch ? 'text' : undefined;
};

const lineIn = (along: number, lit: boolean, moved: number, step: number): Dot | undefined => {
  if (lit && Math.abs(along - moved) < 0.1) return { light: 1, ink: 'text' };

  if (lit) return { light: 1, ink: 'hot' };

  return step % 2 === 0 ? { light: 0.55, ink: 'dim' } : undefined;
};

const layout = (columns: number, rows: number) => {
  const wide = columns >= NARROW;
  const scale = wide ? 1.4 : 1;
  const middle = Math.round((wide ? rows * 0.52 : columns) / (wide ? 1 : 2));

  const spots = wide
    ? [columns * 0.15, columns * 0.5, columns * 0.85]
    : [15, rows * 0.45, rows - 32];

  const [ticket = 0, chat = 0, pull = 0] = spots.map(Math.round);
  const [card, eye] = [(wide ? CARD.across : CARD.down) * scale + 5, EYE * scale + 5];
  const label = wide ? 0 : LABEL;

  return {
    wide,
    scale,
    middle,
    at: { ticket, chat, 'pull request': pull } satisfies Record<Page, number>,
    first: [ticket + card + label, chat - eye],
    second: [chat + eye + label, pull - card],
    rise: wide ? { from: 24, most: rows * 0.2 } : { from: 26, most: 20 },
  };
};

const between = (value: number, [from = 0, to = 0]: number[]) => (value - from) / (to - from);

const gazeAt = (on: Page, wide: boolean) => {
  const side = on === 'chat' ? 0 : 0.8;
  const toward = on === 'ticket' ? -side : side;

  return wide ? { x: toward, y: 0 } : { x: 0, y: toward };
};

export const linkedDots =
  ({ on, hop, opened }: Linked, t: number): Scene =>
  (columns, rows) => {
    const { wide, scale, middle, at, first, second, rise } = layout(columns, rows);

    const goes = (a: Page, b: Page) =>
      Boolean(hop && ((hop.from === a && hop.to === b) || (hop.from === b && hop.to === a)));

    const moved = (from: Page) => (hop?.from === from ? hop.share : 1 - (hop?.share ?? 0));

    const eye = {
      x: wide ? at.chat : middle,
      y: wide ? middle : at.chat,
      radius: EYE * scale,
      gaze: gazeAt(on, wide),
      t,
    };

    const linksIn = (along: number, away: number, x: number, y: number): Dot | undefined => {
      const step = x + y;
      const [one, two] = [between(along, first), between(along, second)];

      if (Math.abs(away) < 1 && one >= 0 && one <= opened.chat && one <= 1) {
        return lineIn(one, goes('ticket', 'chat'), moved('ticket'), step);
      }

      if (Math.abs(away) < 1 && two >= 0 && two <= opened['pull request'] && two <= 1) {
        return lineIn(two, goes('chat', 'pull request'), moved('chat'), step);
      }

      const round = between(along, [at.ticket, at['pull request']]);
      const bend = rise.from + Math.sqrt(Math.max(0, 1 - (round * 2 - 1) ** 2)) * rise.most;

      return round >= 0 && round < opened['pull request'] && Math.abs(away - bend) < 1.1
        ? lineIn(round, goes('ticket', 'pull request'), moved('ticket'), step)
        : undefined;
    };

    return (x, y) => {
      const [along, away] = wide ? [x, middle - y] : [y, x - middle];
      const across = wide ? 0 : x - middle;
      const down = wide ? y - middle : 0;

      const place = (page: Page): [number, number] => {
        const [u, v] = wide ? [x - at[page], down] : [across, y - at[page]];

        return [Math.round(u / scale), Math.round(v / scale)];
      };

      const drawn = speckle(x * 1.3, y * 2.1);

      return (
        (drawn < opened.chat ? eyeIn(x, y, eye) : undefined) ??
        cardIn(...place('ticket'), 'blue', on === 'ticket', ticketIn) ??
        (drawn < opened['pull request']
          ? cardIn(...place('pull request'), 'green', on === 'pull request', pullIn)
          : undefined) ??
        linksIn(along, away, x, y)
      );
    };
  };
