import { expect, test } from 'bun:test';

import { typingTime } from '../motion/typed';
import { FACTORY_LOOP, factoryCaption, FINISHED_AT, stageStates } from './factory-timeline';

const captions = () => {
  const shown: { start: number; text: string }[] = [];

  for (let t = 0; t < FACTORY_LOOP; t += 0.01) {
    const caption = factoryCaption(t);

    if (caption.start !== shown.at(-1)?.start) shown.push(caption);
  }

  return shown;
};

test('the run starts waiting and ends with every stage done or skipped', () => {
  expect(stageStates(0).every((state) => state === 'waiting')).toBe(true);
  expect(stageStates(FINISHED_AT).every((state) => state === 'done' || state === 'skipped')).toBe(
    true,
  );
});

test('a caption shows from the start of the run, and each later one from the moment it starts', () => {
  const shown = captions();
  const starts = shown.map(({ start }) => start);

  expect(starts[0]).toBe(0);
  expect(starts.length).toBeGreaterThan(1);
  expect(starts).toEqual(starts.toSorted((a, b) => a - b));

  for (const { start, text } of shown) expect(factoryCaption(start)).toEqual({ start, text });
});

test('each caption finishes typing and stays a moment before the next replaces it', () => {
  const shown = captions();

  shown.forEach(({ start, text }, index) => {
    const next = shown[index + 1]?.start ?? FACTORY_LOOP;

    expect(next - start - typingTime(text)).toBeGreaterThanOrEqual(0.5);
  });
});
