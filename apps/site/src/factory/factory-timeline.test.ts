import { expect, test } from 'bun:test';

import { typingTime } from '../motion/typed';
import {
  CAPTION_LINES,
  FACTORY_LOOP,
  factoryCaption,
  FINISHED_AT,
  stageStates,
} from './factory-timeline';

test('the run starts waiting and ends with every stage done or skipped', () => {
  expect(stageStates(0).every((state) => state === 'waiting')).toBe(true);
  expect(stageStates(FINISHED_AT).every((state) => state === 'done' || state === 'skipped')).toBe(
    true,
  );
});

test('the caption is the last line that has started, from the first on', () => {
  const [[, opening]] = CAPTION_LINES;

  expect(factoryCaption(0).text).toBe(opening);

  CAPTION_LINES.forEach(([start, text], index) => {
    const next = CAPTION_LINES[index + 1]?.[0] ?? FACTORY_LOOP;

    expect(factoryCaption(start)).toEqual({ start, text });
    expect(factoryCaption((start + next) / 2)).toEqual({ start, text });
  });
});

test('each caption finishes typing and stays a moment before the next replaces it', () => {
  CAPTION_LINES.forEach(([start, text], index) => {
    const next = CAPTION_LINES[index + 1]?.[0] ?? FACTORY_LOOP;

    expect(next - start - typingTime(text)).toBeGreaterThanOrEqual(0.5);
  });
});
