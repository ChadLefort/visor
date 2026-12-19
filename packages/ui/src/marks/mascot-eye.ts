import { IDLE_MS, LETTER_MS, READ_REACH, readingColumn } from '@visor/brand/intro';
import { EYE_STEP_MS } from '@visor/brand/mascot-life';

type Walk = { at: number[]; target: number[]; step?: ReturnType<typeof setTimeout> };

// oxlint-disable-next-line visor/comments -- Home's typing watcher and the mark's own life both move one pupil
// One walk per pupil, so the mark's own life and whatever else moves its eye (typing, reading) take
// turns from where the pupil really is.
const walks = new WeakMap<Element, Walk>();

const walkOf = (pupil: Element) => {
  const known = walks.get(pupil);

  if (known) return known;

  const walk: Walk = { at: [0, 0], target: [0, 0] };

  walks.set(pupil, walk);

  return walk;
};

export const stillness = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export type Eye = {
  look: (x: number, y: number) => void;
  looking: () => number;
  centred: () => boolean;
  stop: () => void;
};

const draw = (pupil: Element, { at }: Walk) =>
  pupil.setAttribute('transform', `translate(${at[0]} ${at[1]})`);

const walk = (pupil: Element, state: Walk) => {
  state.step = undefined;

  if (state.at[0] === state.target[0] && state.at[1] === state.target[1]) return;

  state.at = state.at.map((value, axis) => value + Math.sign((state.target[axis] ?? 0) - value));
  draw(pupil, state);
  state.step = setTimeout(() => walk(pupil, state), EYE_STEP_MS);
};

export const eyeOf = (pupil: () => Element | null | undefined): Eye => ({
  look: (x, y) => {
    const element = pupil();

    if (!element) return;

    const state = walkOf(element);

    state.target = [x, y];

    if (stillness()) {
      clearTimeout(state.step);
      state.at = [x, y];
      draw(element, state);
    } else if (!state.step) walk(element, state);
  },
  looking: () => {
    const element = pupil();

    return element ? (walkOf(element).target[0] ?? 0) : 0;
  },
  centred: () => {
    const element = pupil();

    return !element || walkOf(element).target.every((value) => value === 0);
  },
  stop: () => {
    const element = pupil();

    if (!element) return;

    const state = walkOf(element);

    clearTimeout(state.step);
    state.step = undefined;
  },
});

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
