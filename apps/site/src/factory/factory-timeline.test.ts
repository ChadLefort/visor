import { expect, test } from 'bun:test';

import { typingTime } from '../motion/typed';
import {
  CAPTION_LINES,
  currentStage,
  FACTORY_LOOP,
  factoryCaption,
  FINISHED_AT,
  PACE,
  stageStates,
} from './factory-timeline';

test('the run starts waiting and ends with every stage done but the skipped one', () => {
  expect(stageStates(0).every((state) => state === 'waiting')).toBe(true);
  expect(stageStates(FINISHED_AT)).toEqual([
    'done',
    'done',
    'skipped',
    'done',
    'done',
    'done',
    'done',
    'done',
  ]);
});

test('Branch waits for approval in Manual, and Review blocks on its question', () => {
  expect(stageStates(2 * PACE)[1]).toBe('approval');
  expect(stageStates(8 * PACE)[5]).toBe('blocked');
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

test('the Sentinel works on the first unfinished stage, and rests on the last when all are done', () => {
  expect(currentStage(stageStates(2 * PACE))).toBe(1);
  expect(currentStage(stageStates(FINISHED_AT))).toBe(7);
});

test('each caption finishes typing and stays a moment before the next replaces it', () => {
  CAPTION_LINES.forEach(([start, text], index) => {
    const next = CAPTION_LINES[index + 1]?.[0] ?? FACTORY_LOOP;

    expect(next - start - typingTime(text)).toBeGreaterThanOrEqual(0.5);
  });
});
