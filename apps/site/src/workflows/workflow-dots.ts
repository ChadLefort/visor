import { clamp } from '@visor/brand/dither/grid';

import type { Dot } from '../dither/dither';
import type { Scene } from '../dither/DotCanvas';
import { blend, ease, eyeIn } from '../dither/shapes';
import { centres, progressAt } from './workflows-timeline';
import type { StageState, Workflow } from './workflows-timeline';

export const LINE = 41;
export const LANES = [14, LINE, 68];

const NARROW = 240;
const MOVE = 0.42;
const AHEAD = { x: 0.75, y: 0.15 };

const CHECK = ['......#', '.....##', '#...##.', '##.##..', '.###...', '..#....'];

interface Track {
  middles: number[];
  states: StageState[];
  split: number;
  open: number;
  close: number;
  orb: number;
}

interface Rider {
  x: number;
  y: number;
  radius: number;
}

const laneAt = (lane: number, x: number, { open, close }: Track) => {
  const bend = (close - open) * 0.26;

  return LINE + (lane - LINE) * Math.min(ease((x - open) / bend), ease((close - x) / bend));
};

const orbIn = (u: number, v: number, state: StageState, orb: number): Dot | undefined => {
  const r = Math.hypot(u, v) / orb;

  if (r > 1) return undefined;

  if (state !== 'done') return { light: r > 0.76 ? 0.6 : 0, ink: 'dim' };

  if (orb > 6 && CHECK[Math.round(v) + 3]?.[Math.round(u) + 3] === '#') {
    return { light: 1, ink: 'shade' };
  }

  const above = 0.62 * Math.sqrt(1 - r * r) - (0.3 * u + 0.72 * v) / orb;

  return { light: 0.42 + above * 0.6, ink: 'hot', behind: 'hollow' };
};

const ridersOf = (track: Track, progress: ReturnType<typeof progressAt>, size: number): Rider[] => {
  const { middles, split, open, close } = track;
  const { current, share, into } = progress;

  if (current === split) {
    return LANES.map((lane, index) => {
      const along = ease(share * (1.3 - index * 0.13));
      const x = blend(open, close, along);
      const small = Math.min(1, along / 0.2, (1 - along) / 0.2);

      return { x, y: laneAt(lane, x, track), radius: blend(size, size * 0.56, small) };
    });
  }

  const stopAt = (index: number) => (index === split ? close : middles[index]);
  const to = stopAt(current) ?? 0;

  return [{ x: blend(stopAt(current - 1) ?? -size, to, ease(into / MOVE)), y: LINE, radius: size }];
};

const lineIn = (x: number, y: number, track: Track, riders: Rider[]): Dot | undefined => {
  const forked = x > track.open && x < track.close;

  for (const [index, lane] of (forked ? LANES : [LINE]).entries()) {
    const away = Math.abs(y - (forked ? laneAt(lane, x, track) : LINE));

    if (away >= 1) continue;

    const reached = (riders[index] ?? riders[0])?.x ?? 0;

    if (x < reached) return { light: 0.9, ink: 'hot' };

    if (away < 0.6 && x % 3 === 0) return { light: 1, ink: 'dim' };
  }

  return undefined;
};

const haloIn = (x: number, y: number, riders: Rider[], asking: boolean): Dot | undefined => {
  for (const rider of riders) {
    const r = Math.hypot(x - rider.x, y - rider.y) / rider.radius;

    if (asking && r > 1.14 && r < 1.27) return { light: 0.6, ink: 'warning' };

    if (r < 1.4) return { light: clamp(1.4 - r) * 0.5, ink: asking ? 'warning' : 'hot' };
  }

  return undefined;
};

export const workflowDots =
  (workflow: Workflow, elapsed: number): Scene =>
  (columns) => {
    const middles = centres(workflow).map((middle) => (middle / 100) * columns);
    const progress = progressAt(workflow, elapsed);
    const split = workflow.stages.findIndex((stage) => stage.runs);
    const wide = columns >= NARROW;

    const track: Track = {
      middles,
      split,
      states: progress.states,
      open: middles[split - 1] ?? columns,
      close: middles[split + 1] ?? columns,
      orb: wide ? 8 : 4,
    };

    const riders = ridersOf(track, progress, wide ? 17 : 9);
    const asking = progress.states[progress.current] === 'asking';
    const [first, last] = [middles[0] ?? 0, middles.at(-1) ?? 0];

    return (x, y) => {
      for (const rider of riders) {
        const eye = eyeIn(x, y, { ...rider, gaze: AHEAD, t: elapsed });

        if (eye) return eye;
      }

      for (const [index, middle] of middles.entries()) {
        const orb =
          index === split
            ? undefined
            : orbIn(x - middle, y - LINE, progress.states[index] ?? 'waiting', track.orb);

        if (orb) return orb;
      }

      const line = x >= first && x <= last ? lineIn(x, y, track, riders) : undefined;

      return line ?? haloIn(x, y, riders, asking);
    };
  };
