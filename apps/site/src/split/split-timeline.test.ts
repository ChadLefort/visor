import { expect, test } from 'bun:test';

import { LOOP, REST, seatsAt, stageAt, STAGES, toldAt } from './split-timeline';

const STEP = 0.01;
const times = Array.from({ length: LOOP / STEP }, (_, step) => step * STEP);

const firstWhen = (happened: (t: number) => boolean) => {
  const t = times.find(happened);

  if (t === undefined) throw new Error('It never happens within the loop.');

  return t;
};

const statuses = (t: number) => seatsAt(t).map(({ status }) => status);

const start = firstWhen((t) => stageAt(t) === 'Run');

test('every part works at the same time once Start is pressed', () => {
  const together = firstWhen((t) => seatsAt(t).every(({ written }) => written > 0));

  expect(statuses(start - STEP)).toEqual(['Waits for Start', 'Waits for Start', 'Waits for Start']);
  expect(statuses(together)).toEqual([
    'bunx playwright test',
    'k6 run --stage 15s:10000 load.js',
    'Working',
  ]);
});

test('a pulse goes down each wire at Start and comes back with its report', () => {
  for (const [index, printed] of ['640 passed (38.0m)', '10000/10000 VUs', 'Done'].entries()) {
    const seat = (t: number) => seatsAt(t)[index];
    const done = firstWhen((t) => seat(t)?.status === printed);
    const back = firstWhen((t) => seat(t)?.status === 'Handed back');

    expect(seat(start)?.pulse).toBeCloseTo(0, 1);
    expect(seat(start + (back - done) / 2)?.pulse).toBeCloseTo(0.5, 1);
    expect(seat(done)?.pulse).toBeCloseTo(1, 1);
    expect(seat(back)?.pulse).toBeUndefined();
  }
});

test('the stages run in order, and the stack is combined once every report is back', () => {
  expect([...new Set(times.map(stageAt))]).toEqual([...STAGES]);
  expect(statuses(firstWhen((t) => stageAt(t) === 'Combine'))).toEqual([
    'Handed back',
    'Handed back',
    'Handed back',
  ]);
});

test("the council's reviewer waits for both workers, and the report lands last", () => {
  const reported = firstWhen((t) => toldAt(t) === 'No verified in-scope issues.');

  for (const t of times) {
    if (stageAt(t) !== 'Review') continue;

    const [first, second, reviewer] = statuses(t);

    if (reviewer !== 'Waiting') expect([first, second]).toEqual(['Done', 'Done']);
  }

  expect(statuses(reported)).toEqual(['Done', 'Done', 'Done']);
  expect(reported).toBeLessThan(REST);
});
