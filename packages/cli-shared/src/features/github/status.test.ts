import { expect, it } from 'bun:test';

import { currentColors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { statusColor, statusIcon } from './status';

const hex = currentColors();

it('shows completed success as passed', () => {
  expect(statusIcon('completed', 'success')).toBe(icons.checkmark);
  expect(statusColor(hex, 'completed', 'success')).toBe(hex.success);
});

it.each(['timed_out', 'startup_failure', 'action_required', 'error', 'failure'])(
  'shows completed %s as failed in either case',
  (conclusion) => {
    expect(statusIcon('completed', conclusion)).toBe(icons.error);
    expect(statusColor(hex, 'COMPLETED', conclusion.toUpperCase())).toBe(hex.error);
  },
);

it.each(['queued', 'in_progress', 'waiting', 'requested'])(
  'keeps unfinished %s running despite a stale conclusion',
  (status) => {
    for (const conclusion of ['success', 'failure', '', null]) {
      expect(statusIcon(status, conclusion)).toBe(icons.circle);
      expect(statusColor(hex, status, conclusion)).toBe(hex.warn);
    }
  },
);

it.each(['cancelled', 'skipped', 'neutral', 'unknown', '', null])(
  'shows completed %s as neutral',
  (conclusion) => {
    expect(statusIcon('completed', conclusion)).toBe(icons.dash);
    expect(statusColor(hex, 'completed', conclusion)).toBe(hex.muted);
  },
);
