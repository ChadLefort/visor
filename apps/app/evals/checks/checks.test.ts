import { describe, expect, test } from 'bun:test';

import type { Call } from '../chats/case';
import { called, calledTimes, neverCalled, says } from './checks';
import { instant, onDay } from './dates';
import { absent, holds, listOf } from './matches';

const add: Call = {
  name: 'todos',
  args: { action: 'add', title: 'Renew passport', tags: ['home', 'papers'] },
  via: 'model',
};

const outcome = (calls: Call[], answer = '') => ({ calls, answer, root: '', profile: '' });

describe('called', () => {
  test('finds a call by some of its arguments', () => {
    const checked = called('todos', {
      title: /passport/i,
      tags: holds('papers'),
      dueAt: absent,
    });

    expect(checked(outcome([add]))).toBeUndefined();
    expect(called('todos', { tags: listOf(1) })(outcome([add]))).toBeString();
    expect(called('todos', { time: { start: 'now' } })(outcome([add]))).toBeString();
  });

  test('a failed call does not count, but is still a call that was made', () => {
    const failed = outcome([{ ...add, error: 'no' }]);

    expect(called('todos')(failed)).toBeString();
    expect(calledTimes('todos', 0)(failed)).toBeUndefined();
    expect(neverCalled('todos')(failed)).toBeString();
  });
});

test('says wants every pattern', () => {
  expect(says(/dome/, /61/)(outcome([], 'The dome lamp, 61 dollars'))).toBeUndefined();
  expect(says(/dome/, /61/)(outcome([], 'The dome lamp'))).toBeString();
});

test('times are read in the evals’ zone, in winter and in summer', () => {
  expect(instant('2027-01-08', '15:00')).toBe('2027-01-08T21:00:00.000Z');
  expect(instant('2027-07-08', '15:00')).toBe('2027-07-08T20:00:00.000Z');
  expect(onDay('2027-01-08', '23:30')('2027-01-09T05:30:00.000Z')).toBe(true);
});
