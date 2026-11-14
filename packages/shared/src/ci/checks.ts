import type { GithubCheckState } from '../github';

export const CHECK_STATE = {
  failed: { label: 'Failed', runLabel: 'Failed', order: 0 },
  running: { label: 'Running', runLabel: 'In progress', order: 1 },
  none: { label: 'No checks yet', runLabel: 'Queued', order: 2 },
  neutral: { label: 'Skipped or cancelled', runLabel: 'Skipped or cancelled', order: 3 },
  passed: { label: 'Passed', runLabel: 'Succeeded', order: 4 },
} satisfies Record<GithubCheckState, { label: string; runLabel: string; order: number }>;

// Failing beats running, which beats passing, so the summary never hides a problem.
export const overallCiState = (states: GithubCheckState[]): GithubCheckState => {
  if (!states.length) return 'none';

  return (
    states
      .filter((state) => state !== 'none')
      .sort((a, b) => CHECK_STATE[a].order - CHECK_STATE[b].order)[0] ?? 'passed'
  );
};

/**
 * Several pull requests at once: a failure or a run still going shows first, and one with no runs,
 * or none read, means the rest can't be called passed.
 */
export const pullsCiState = (states: GithubCheckState[]): GithubCheckState => {
  const seen = overallCiState(states.filter((state) => state !== 'none'));

  if (seen === 'failed' || seen === 'running') return seen;

  return states.includes('none') ? 'none' : seen;
};
