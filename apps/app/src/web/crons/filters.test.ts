import { expect, it } from 'bun:test';

import type { Cron, CronRun } from '@visor/shared/crons/crons';

import { CRON_FILTERS } from './filters';
import { cronFixture } from './sidebar-conversations.fixture';

const cron = (run: CronRun, enabled = true): Cron => ({ ...cronFixture, enabled, runs: [run] });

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
