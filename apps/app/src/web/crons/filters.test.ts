import { expect, it } from 'bun:test';

import type { Cron, CronRun } from '@visor/shared/crons/crons';

import { CRON_FILTERS } from './filters';

const cron = (run: CronRun, enabled = true): Cron => ({
  id: 'cron-fixture',
  revision: 0,
  name: 'Plant care',
  prompt: 'Remind me about the plants.',
  schedule: { kind: 'weekly', days: [1], times: ['09:00'] },
  timeZone: 'UTC',
  summary: 'Mondays at 9:00 AM',
  enabled,
  runs: [run],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

const attention = CRON_FILTERS.find((filter) => filter.id === 'attention');
const at = '2026-01-05T09:00:00.000Z';

it.each([
  [{ at, status: 'failed', error: 'Model unavailable' }, true],
  [{ at, status: 'missed' }, true],
  [
    { at, status: 'skipped', error: 'A linked todo was completed, removed, or is unavailable.' },
    true,
  ],
  [{ at, status: 'skipped' }, false],
  [{ at, status: 'started', chat: 'chat-fixture' }, false],
] satisfies [CronRun, boolean][])('needs attention after a %j run: %p', (run, expected) => {
  expect(attention?.test(cron(run))).toBe(expected);
  expect(attention?.test(cron(run, false))).toBe(false);
});
