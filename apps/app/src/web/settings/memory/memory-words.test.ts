import { expect, it } from 'bun:test';

import type { MemoryReviewView } from '@visor/shared/agents/memory';

import { entryCount, reviewStatus, whenSaid } from './memory-words';

const NOW = new Date(2026, 10, 16, 14, 30);

const local = (day: number, hour: number) => new Date(2026, 10, day, hour).toISOString();

const review = (runs: MemoryReviewView['runs'], nextAt?: string): MemoryReviewView => ({
  settings: { enabled: true, time: '03:00', timeZone: 'UTC' },
  nextAt,
  running: false,
  runs,
});

it('says when, by the day it falls on', () => {
  expect(whenSaid(local(16, 3), NOW)).toBe('today at 03:00');
  expect(whenSaid(local(17, 3), NOW)).toBe('tomorrow at 03:00');
  expect(whenSaid(local(15, 21), NOW)).toBe('yesterday at 21:00');
  expect(whenSaid(local(12, 3), NOW)).toMatch(/^on .*12.* at 03:00$/);
});

it('counts entries in words', () => {
  expect([0, 1, 12].map(entryCount)).toEqual(['No entries', '1 entry', '12 entries']);
});

it('says what the last review found and when the next one runs', () => {
  expect(
    reviewStatus(
      review([{ at: local(16, 3), outcome: 'reviewed', checked: 41, flagged: 3 }], local(17, 3)),
      NOW,
    ),
  ).toEqual([
    'Last review today at 03:00. 41 entries checked, 3 flagged.',
    'Next review tomorrow at 03:00.',
  ]);
});

it('gives a skipped or failed review’s reason, or says it did neither', () => {
  expect(
    reviewStatus(
      review([
        {
          at: local(16, 3),
          outcome: 'skipped',
          checked: 0,
          flagged: 0,
          error: 'Automatic runs are paused.',
        },
      ]),
      NOW,
    ),
  ).toEqual(['Last review today at 03:00. Automatic runs are paused.']);
  expect(
    reviewStatus(review([{ at: local(16, 3), outcome: 'failed', checked: 0, flagged: 0 }]), NOW),
  ).toEqual(['Last review today at 03:00 failed.']);
  expect(reviewStatus(review([]), NOW)).toEqual([]);
});
