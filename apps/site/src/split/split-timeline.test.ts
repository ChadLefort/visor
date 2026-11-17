import { expect, test } from 'bun:test';

import {
  backAt,
  COMBINE_AT,
  doneAt,
  LINES,
  lineStateAt,
  LOOP,
  memberStateAt,
  progressAt,
  pulseAt,
  REPORT_AT,
  REST,
  REVIEW_AT,
  REVIEWERS,
  stageAt,
  START_AT,
  TRAVEL,
  WORKERS,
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

test('the stack is combined once every report is back, then the Review stage follows', () => {
  expect(LINES.every((line) => backAt(line) < COMBINE_AT)).toBe(true);
  expect(stageAt(START_AT - 0.1)).toBe('Split');
  expect(stageAt(START_AT + 1)).toBe('Run');
  expect(stageAt(COMBINE_AT)).toBe('Combine');
  expect(stageAt(REVIEW_AT)).toBe('Review');
});

test("the council's reviewers wait for every worker, and the report lands last", () => {
  const reviewer = REVIEWERS[0];
  const workersDone = (t: number) => WORKERS.every((worker) => memberStateAt(worker, t) === 'Done');

  if (!reviewer) throw new Error('The council has a reviewer.');

  for (let t = REVIEW_AT; t < REPORT_AT; t += 0.1)
    if (memberStateAt(reviewer, t) !== 'Waiting') expect(workersDone(t)).toBe(true);

  expect(memberStateAt(reviewer, REPORT_AT)).toBe('Done');
  expect(REST).toBeLessThan(LOOP);
  expect(LINES.map((line) => lineStateAt(line, REST))).toEqual(['back', 'back', 'back']);
});
