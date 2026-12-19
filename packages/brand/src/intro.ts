// oxlint-disable-next-line visor/comments -- the CLI's loader imports SCAN from here
// The mascot's launch intro, which the installed app, the desktop window and the CLI all play: the
// mark shows whole, its eye flickers on, then looks left and right once and comes back to centre.
// The CLI's loader scans the same look around.

export const MASCOT_REACH = 3;

export const READ_REACH = 3;

export const readingColumn = (across: number) =>
  Math.round(-READ_REACH + 2 * READ_REACH * Math.min(1, Math.max(0, across)));

export const LETTER_MS = 110;

export const IDLE_MS = 1000;

const swing = (side: -1 | 1) =>
  Array.from(
    { length: 2 * MASCOT_REACH },
    (_, step) => side * Math.min(step + 1, 2 * MASCOT_REACH - step),
  );

const LOOK = [0, ...swing(-1), 0, ...swing(1), 0];

export const SCAN = [...LOOK, 0, 0, 0, 0, 0];

export const SCAN_MS = SCAN.length * 100;

const FLICKER = [
  [40, true],
  [85, false],
  [130, true],
] as const;

const SWEEP = { from: 160, step: 22 };

export const INTRO_MS = SWEEP.from + LOOK.length * SWEEP.step + 40;

export const INTRO_FADE_MS = 160;

export type IntroFrame = {
  lit: boolean;
  eye: number;
};

export const introFrame = (ms: number): IntroFrame => {
  const sweep = Math.floor((ms - SWEEP.from) / SWEEP.step);

  return {
    lit: FLICKER.findLast(([at]) => ms >= at)?.[1] ?? false,
    eye: sweep < 0 ? 0 : (LOOK[sweep] ?? 0),
  };
};
