import { expect, test } from 'bun:test';

import {
  backAt,
  COMBINE_AT,
  doneAt,
  LINES,
  lineStateAt,
  LOOP,
  progressAt,
  pulseAt,
  REST,
  stageAt,
  START_AT,
  TRAVEL,
} from './split-timeline';

const [api, page, docs] = LINES;

if (!api || !page || !docs) throw new Error('The split has three lines.');

test('every line works at the same time once Start is pressed', () => {
  const together = START_AT + TRAVEL + 0.5;

  expect(LINES.map((line) => lineStateAt(line, START_AT - 0.1))).toEqual([
    'proposed',
    'proposed',
    'proposed',
  ]);
  expect(LINES.map((line) => lineStateAt(line, together))).toEqual([
    'working',
    'working',
    'working',
  ]);
  expect(LINES.every((line) => progressAt(line, together) > 0)).toBe(true);
});

test('a pulse goes down each wire at Start and comes back with its report', () => {
  expect(pulseAt(api, START_AT + TRAVEL / 2)).toBeCloseTo(0.5);
  expect(pulseAt(page, START_AT + TRAVEL / 2)).toBeCloseTo(0.5);
  expect(pulseAt(api, doneAt(api) + TRAVEL / 4)).toBeCloseTo(0.75);
  expect(pulseAt(api, backAt(api) + 0.1)).toBeUndefined();
  expect(pulseAt(docs, START_AT + 0.1)).toBeUndefined();
});

test('the stack is combined once every report is back, and the loop holds it', () => {
  expect(LINES.every((line) => backAt(line) < COMBINE_AT)).toBe(true);
  expect(stageAt(START_AT - 0.1)).toBe('Split');
  expect(stageAt(START_AT + 1)).toBe('Run');
  expect(stageAt(COMBINE_AT)).toBe('Combine');
  expect(REST).toBeLessThan(LOOP);
  expect(LINES.map((line) => lineStateAt(line, REST))).toEqual(['back', 'back', 'back']);
});
