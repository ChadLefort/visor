import { IDLE_MS, LETTER_MS, READ_REACH, readingColumn } from '@visor/brand/intro';

// How long each mark pixel of the way takes.
const STEP_MS = 50;

const stillness = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export type Eye = { look: (x: number, y: number) => void; looking: () => number; stop: () => void };

/**
 * Moves a Sentinel's pupil toward where it's told to look, a whole mark pixel per step. It writes the
 * pupil's transform itself, so following typing re-renders nothing. With reduced motion it jumps.
 */
export const eyeOf = (pupil: () => Element | null | undefined): Eye => {
  let at = [0, 0];
  let target = [0, 0];
  let step: ReturnType<typeof setTimeout> | undefined;

  const draw = () => pupil()?.setAttribute('transform', `translate(${at[0]} ${at[1]})`);

  const walk = () => {
    step = undefined;

    if (at[0] === target[0] && at[1] === target[1]) return;

    at = at.map((value, axis) => value + Math.sign((target[axis] ?? 0) - value));
    draw();
    step = setTimeout(walk, STEP_MS);
  };

  return {
    look: (x, y) => {
      target = [x, y];

      if (stillness()) {
        clearTimeout(step);
        step = undefined;
        at = target;
        draw();
      } else if (!step) walk();
    },
    looking: () => target[0] ?? 0,
    stop: () => clearTimeout(step),
  };
};

/**
 * Has the eye read `letters` letters as `.typed-text` types them: down at the line, left to right a
 * letter at a time, then back up a moment after the last. Returns what stops it.
 */
export const readAlong = (eye: Eye, letters: number) => {
  if (stillness() || !letters) return () => {};

  const timers = [
    ...Array.from({ length: letters }, (_, letter) =>
      setTimeout(
        () => eye.look(readingColumn(letter / Math.max(1, letters - 1)), READ_REACH),
        letter * LETTER_MS,
      ),
    ),
    setTimeout(() => eye.look(0, 0), letters * LETTER_MS + IDLE_MS),
  ];

  return () => {
    for (const timer of timers) clearTimeout(timer);
  };
};
