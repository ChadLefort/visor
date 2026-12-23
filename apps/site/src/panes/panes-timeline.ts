import { clamp } from '../dither/dither';
import { ease } from '../dither/shapes';

const LINES = [
  { at: 0, line: 'Start with a chat' },
  { at: 2.4, line: 'Drag the browser in beside it' },
  { at: 5.6, line: 'Put a terminal under that' },
  { at: 8.2, line: 'Click what looks wrong and say so' },
] as const;

const DRAG = { from: 2.6, to: 4.2 };
const SPLIT = 4.2;
const TERMINAL = 5.8;
const SETTLE = 0.7;
const SHARPEN = 7.4;
const DISSOLVE = 14.8;
const CROSSING = 1.3;

export const PANES_LOOP = DISSOLVE + CROSSING + 0.2;
export const PANES_REST = 12;

export const lineAt = (t: number) => {
  const { line, at } = LINES.findLast((step) => t >= step.at) ?? LINES[0];

  return { line, elapsed: t - at };
};

export interface Layout {
  drag: number | undefined;
  browser: number;
  terminal: number;
}

export const layoutAt = (t: number): Layout => {
  const leaving = t >= DISSOLVE;

  return {
    drag:
      t >= DRAG.from && t < DRAG.to ? clamp((t - DRAG.from) / (DRAG.to - DRAG.from)) : undefined,
    browser: leaving ? 0 : ease((t - SPLIT) / SETTLE),
    terminal: leaving ? 0 : ease((t - TERMINAL) / SETTLE),
  };
};

export const sharpAt = (t: number) =>
  clamp(t < DISSOLVE ? (t - SHARPEN) / CROSSING : 1 - (t - DISSOLVE) / CROSSING);
