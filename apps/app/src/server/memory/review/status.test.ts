import { expect, it } from 'bun:test';

import type { MemoryReviewView } from '@visor/shared/agents/memory';

import { reviewStatus } from './status';

const NOW = new Date('2026-11-16T14:30:00-05:00');

const at = (day: number, hour: number) =>
  new Date(`2026-11-${day}T${String(hour).padStart(2, '0')}:00:00-05:00`).toISOString();

const review = (runs: MemoryReviewView['runs'], nextAt?: string) => ({
  settings: { enabled: true, time: '03:00', timeZone: 'America/New_York' },
  ...(nextAt ? { nextAt } : {}),
  runs,
});

it('says what the last review found and when the next one runs, by the day in the review’s zone', () => {
  expect(
    reviewStatus(
      review([{ at: at(16, 3), outcome: 'reviewed', checked: 41, flagged: 3 }], at(17, 3)),
      NOW,
    ),
  ).toEqual([
    'Last review today at 03:00. 41 entries checked, 3 flagged.',
    'Next review tomorrow at 03:00.',
  ]);
  expect(
    reviewStatus(review([{ at: at(15, 21), outcome: 'reviewed', checked: 1, flagged: 0 }]), NOW),
  ).toEqual(['Last review yesterday at 21:00. 1 entry checked, 0 flagged.']);
  expect(
    reviewStatus(review([{ at: at(12, 3), outcome: 'reviewed', checked: 2, flagged: 0 }]), NOW),
  ).toEqual(['Last review on Nov 12 at 03:00. 2 entries checked, 0 flagged.']);
});

it('gives a skipped or failed review’s reason, or says it did neither', () => {
  expect(
    reviewStatus(
      review([
        {
          at: at(16, 3),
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
    reviewStatus(review([{ at: at(16, 3), outcome: 'failed', checked: 0, flagged: 0 }]), NOW),
  ).toEqual(['Last review today at 03:00 failed.']);
  expect(reviewStatus(review([]), NOW)).toEqual([]);
});
