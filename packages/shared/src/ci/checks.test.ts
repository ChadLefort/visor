import { expect, test } from 'bun:test';

import type { GithubCheck } from '../github';
import { checksByWorkflow, overallCiState, pullsCiState } from './checks';
import byWorkflow from './checks-by-workflow.fixtures.json';

test('checks keep their priority while missing pull checks prevent a passing summary', () => {
  expect(overallCiState([])).toBe('none');
  expect(overallCiState(['none'])).toBe('passed');
  expect(overallCiState(['passed', 'neutral', 'running', 'failed'])).toBe('failed');
  expect(overallCiState(['none', 'neutral', 'passed'])).toBe('neutral');
  expect(pullsCiState(['passed', 'passed'])).toBe('passed');
  // One with no runs, or whose read failed, can't vouch for itself.
  expect(pullsCiState(['none', 'passed'])).toBe('none');
  // A failure or a run still going shows first anyway.
  expect(pullsCiState(['none', 'failed', 'passed'])).toBe('failed');
  expect(pullsCiState(['none', 'running'])).toBe('running');
});

test.each(byWorkflow)('$name', ({ checks, groups }) => {
  expect(
    checksByWorkflow(checks as GithubCheck[]).map(({ workflow, checks: grouped }) => ({
      workflow,
      checks: grouped.map(({ name }) => name),
    })),
  ).toEqual(groups);
});
