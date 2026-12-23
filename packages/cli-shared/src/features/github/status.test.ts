import { expect, it } from 'bun:test';

import { currentColors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { checkState } from '@visor/shared/github/github';

import { checkColor, checkIcon } from './status';

const hex = currentColors();

const looks = (status: string, conclusion: string | null) => {
  const state = checkState(status, conclusion);

  return { icon: checkIcon(state), color: checkColor(hex, state) };
};

const PASSED = { icon: icons.checkmark, color: hex.success };
const FAILED = { icon: icons.error, color: hex.error };
const RUNNING = { icon: icons.circle, color: hex.warn };
const NEUTRAL = { icon: icons.dash, color: hex.muted };

it('shows completed success as passed', () => {
  expect(looks('completed', 'success')).toEqual(PASSED);
});

it.each(['timed_out', 'startup_failure', 'action_required', 'error', 'failure'])(
  'shows completed %s as failed in either case',
  (conclusion) => {
    expect(looks('completed', conclusion)).toEqual(FAILED);
    expect(looks('COMPLETED', conclusion.toUpperCase())).toEqual(FAILED);
  },
);

it.each(['queued', 'in_progress', 'waiting', 'requested'])(
  'keeps unfinished %s running despite a stale conclusion',
  (status) => {
    for (const conclusion of ['success', 'failure', '', null]) {
      expect(looks(status, conclusion)).toEqual(RUNNING);
    }
  },
);

it.each(['cancelled', 'skipped', 'neutral', 'unknown', '', null])(
  'shows completed %s as neutral',
  (conclusion) => {
    expect(looks('completed', conclusion)).toEqual(NEUTRAL);
  },
);
