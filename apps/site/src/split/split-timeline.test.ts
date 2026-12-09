import { expect, test } from 'bun:test';

import {
  COMBINE_AT,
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
  WORKERS,
} from './split-timeline';

const [api, page, docs] = LINES;

if (!api || !page || !docs) throw new Error('The split has three lines.');

const firstWhen = (happened: (t: number) => boolean) => {
  for (let t = 0; t < LOOP; t += 0.001) if (happened(t)) return t;

  throw new Error('It never happens within the loop.');
};

test('every line works at the same time once Start is pressed', () => {
  const together = Math.max(...LINES.map((line) => firstWhen((t) => progressAt(line, t) > 0)));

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
});

test('a pulse goes down each wire at Start and comes back with its report', () => {
  const done = firstWhen((t) => lineStateAt(api, t) === 'done');
  const back = firstWhen((t) => lineStateAt(api, t) === 'back');
  const travel = back - done;

  expect(pulseAt(api, START_AT)).toBe(0);
  expect(pulseAt(api, START_AT + travel / 2)).toBeCloseTo(0.5, 1);
  expect(pulseAt(page, START_AT + travel / 2)).toBeCloseTo(0.5, 1);
  expect(pulseAt(api, done + travel / 4)).toBeCloseTo(0.75, 1);
  expect(pulseAt(api, back + 0.1)).toBeUndefined();
  expect(pulseAt(docs, START_AT + 0.1)).toBeUndefined();
});

test('the stack is combined once every report is back, then the Review stage follows', () => {
  expect(LINES.map((line) => lineStateAt(line, COMBINE_AT))).toEqual(['back', 'back', 'back']);
  expect(stageAt(START_AT - 0.1)).toBe('Split');
  expect(stageAt(START_AT + 1)).toBe('Run');
  expect(stageAt(COMBINE_AT)).toBe('Combine');
  expect(stageAt(REVIEW_AT)).toBe('Review');
});

test("the council's reviewers wait for every worker, and the report lands last", () => {
  const reviewer = REVIEWERS[0];
  const workersDone = (t: number) => WORKERS.every((worker) => memberStateAt(worker, t) === 'Done');

  if (!reviewer) throw new Error('The council has a reviewer.');

  for (let t = REVIEW_AT; t < REPORT_AT; t += 0.1) {
    if (memberStateAt(reviewer, t) !== 'Waiting') expect(workersDone(t)).toBe(true);
  }

  expect(memberStateAt(reviewer, REPORT_AT)).toBe('Done');
  expect(LINES.map((line) => lineStateAt(line, REST))).toEqual(['back', 'back', 'back']);
});
