import { MASCOT_REACH } from '../intro';
import { MASCOT_PARTS, runs } from '../mascot';
import { MASCOT_INKS } from '../mascot-mark';

export type Span = readonly [low: number, high: number];

export const EYE_STEP_MS = 50;

export const IDLE = {
  everyMs: [2400, 5200],
  odds: { blink: 5, glance: 3, dilate: 2 },
} as const satisfies { everyMs: Span; odds: Record<string, number> };

export const TALK_BLINK_MS: Span = [2800, 5600];

export const GLANCE = {
  x: [-MASCOT_REACH, MASCOT_REACH],
  y: [-2, 1],
  holdMs: [900, 1600],
} as const;

export const DILATE_MS = 700;

export const WANDER = {
  x: [-MASCOT_REACH, MASCOT_REACH],
  y: [-2, 2],
  everyMs: [500, 1300],
} as const;

export const SCAN_SIDE_MS = 700;

export const scanSteps = () => {
  const across = 2 * MASCOT_REACH;

  const walk = (from: number, side: number) =>
    Array.from({ length: across }, (_, step) => ({ x: from + side * (step + 1), ms: EYE_STEP_MS }));

  const hold = (steps: { x: number; ms: number }[]) =>
    steps.map((step, index) =>
      index === steps.length - 1
        ? { ...step, ms: SCAN_SIDE_MS - (across - 1) * EYE_STEP_MS }
        : step,
    );

  const leftward = hold(walk(MASCOT_REACH, -1));
  const middle = leftward.findIndex(({ x }) => x === 0);

  return [...leftward.slice(middle), ...hold(walk(-MASCOT_REACH, 1)), ...leftward.slice(0, middle)];
};

export const BLINK = { rowsPerStep: 3, closeStepMs: 12, shutMs: 50, openStepMs: 14 };

export const VOICE_SWELL = 0.04;

export const FLOAT = { periodMs: 5000, rise: 0.05 };

export const BREATH = { periodMs: 3600, swell: 0.08, opacity: [0.55, 0.9] } as const;

export const HALO = {
  across: 300 / 196,
  below: 4 / 196,
  stops: [
    [16, 0],
    [4, 45],
    [0, 70],
  ],
} as const;

export const PERK = {
  look: [0, -2],
  hop: 1 / 32,
  riseMs: 280,
  upMs: 420,
  fallMs: 400,
  settleMs: 800,
} as const;

const lensRows = runs(MASCOT_PARTS.lens).map(([, y]) => y);

export const LENS_TOP = Math.min(...lensRows);

export const LENS_ROWS = Math.max(...lensRows) - LENS_TOP + 1;

export const lidAt = (lid: number) => `translateY(${lid - LENS_ROWS}px)`;

export const LID = { rim: MASCOT_INKS.shell, edge: MASCOT_INKS.hollow };

export const blinkFrames = () => {
  const { rowsPerStep, closeStepMs, shutMs, openStepMs } = BLINK;

  const closing = Array.from({ length: Math.floor(LENS_ROWS / rowsPerStep) }, (_, step) => ({
    lid: (step + 1) * rowsPerStep,
    ms: closeStepMs,
  }));

  const opening = Array.from(
    { length: Math.floor((LENS_ROWS - rowsPerStep) / rowsPerStep) + 1 },
    (_, step) => ({
      lid: LENS_ROWS - (step + 1) * rowsPerStep,
      ms: openStepMs,
    }),
  );

  return [...closing, { lid: LENS_ROWS, ms: shutMs }, ...opening, { lid: 0, ms: 0 }];
};

export const between = ([low, high]: Span) => low + Math.floor(Math.random() * (high - low + 1));
