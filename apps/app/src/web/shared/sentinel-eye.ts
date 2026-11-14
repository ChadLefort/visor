import { SENTINEL_REACH } from '@visor/brand/intro';

// How far the pupil looks, in mark pixels, and how long each pixel of the way takes. Reading looks
// down as well as across, so it stops a pixel short of the scan's reach to keep the pupil in the lens.
export const REACH = SENTINEL_REACH - 1;
const STEP_MS = 50;

/** How long the eye keeps looking down after the last letter before it looks back up. */
export const IDLE_MS = 1000;

/** How long typed text takes per letter, as `.typed-text` types it. */
export const LETTER_MS = 110;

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
        () => eye.look(Math.round(-REACH + (2 * REACH * letter) / Math.max(1, letters - 1)), REACH),
        letter * LETTER_MS,
      ),
    ),
    setTimeout(() => eye.look(0, 0), letters * LETTER_MS + IDLE_MS),
  ];

  return () => {
    for (const timer of timers) clearTimeout(timer);
  };
};
