import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import {
  checkState,
  GITHUB_REVIEW_EVENTS,
  githubJob,
  githubRun,
  parseActionJob,
  parseActionRun,
  parseGithubCheck,
  parseWorkflowRuns,
  pullTicket,
  reviewAccepts,
} from './github';
import type { GithubCheck } from './github';
import fixtures from './github.fixtures.json';

test("a pull request's ticket comes from its branch, then its title", () => {
  const ticket = (branch: string, title: string) => pullTicket({ branch, title }, ['PROJ']);

  expect(ticket('PROJ-5310-footer-links', 'PROJ-5201: Other')).toBe('PROJ-5310');
  expect(ticket('footer-links', 'PROJ-5310: Point links')).toBe('PROJ-5310');
  expect(ticket('utf-8-fix', 'Read files as UTF-8')).toBeUndefined();
  expect(ticket('xPROJ-12', 'XPROJ-5310 notes')).toBeUndefined();
});

test("a pull request's ticket comes from any linked project, lowercase only to start a branch", () => {
  const keys = ['TEST', 'GEL', 'CORE'];

  expect(pullTicket({ branch: 'TEST-412-retry-webhooks', title: '' }, keys)).toBe('TEST-412');
  expect(pullTicket({ branch: 'pin-node', title: 'CORE-77: Pin Node' }, keys)).toBe('CORE-77');
  expect(pullTicket({ branch: 'gel-77-offline-cart', title: '' }, keys)).toBe('GEL-77');
  expect(pullTicket({ branch: 'PROJ-5310-footer-links', title: '' }, keys)).toBeUndefined();
  expect(pullTicket({ branch: 'iso-dates', title: 'Handle ISO-8601 dates' }, keys)).toBeUndefined();
  expect(pullTicket({ branch: 'fix-typo-in-footer', title: 'Fix a typo' }, keys)).toBeUndefined();
  expect(pullTicket({ branch: 'chell/gel-77-cart', title: '' }, keys)).toBe('GEL-77');
  expect(pullTicket({ branch: 'fix-flaky-test-3', title: '' }, keys)).toBeUndefined();
  expect(pullTicket({ branch: 'fix', title: 'Fix test-3 again' }, keys)).toBeUndefined();
  expect(pullTicket({ branch: 'TEST-41x', title: '' }, keys)).toBeUndefined();
});

test('a check is neutral when cancelled or skipped, in either case and either vocabulary', () => {
  expect(checkState('COMPLETED', 'SUCCESS')).toBe('passed');
  expect(checkState('completed', 'timed_out')).toBe('failed');
  expect(checkState('COMPLETED', 'ACTION_REQUIRED')).toBe('failed');
  expect(checkState('COMPLETED', 'CANCELLED')).toBe('neutral');
  expect(checkState('completed', 'skipped')).toBe('neutral');
  expect(checkState('completed', 'stale')).toBe('neutral');
  expect(checkState('completed', null)).toBe('neutral');
  expect(checkState('IN_PROGRESS', '')).toBe('running');
  expect(checkState('queued', null)).toBe('running');
  expect(checkState('in_progress', 'failure')).toBe('running');
  expect(checkState('COMPLETED', 'ERROR')).toBe('failed');
  expect(checkState('COMPLETED', 'EXPECTED')).toBe('running');
});

test('a rollup check reads the same from gh and from GraphQL, and a status context by its state', () => {
  const detailsUrl = 'https://github.com/o/r/actions/runs/12/job/34';
  const run = { name: 'Lint', status: 'COMPLETED', conclusion: 'FAILURE', detailsUrl };

  const expected: GithubCheck = {
    name: 'Lint',
    workflow: 'CI',
    state: 'failed',
    url: detailsUrl,
    runId: 12,
    jobId: 34,
  };

  expect(parseGithubCheck({ __typename: 'CheckRun', ...run, workflowName: 'CI' })).toEqual(
    expected,
  );
  expect(
    parseGithubCheck({ ...run, checkSuite: { workflowRun: { workflow: { name: 'CI' } } } }),
  ).toEqual(expected);
  expect(parseGithubCheck({ context: 'Storybook', state: 'PENDING' })).toEqual({
    name: 'Storybook',
    state: 'running',
  });
  expect(parseGithubCheck({ context: 'Deploy', state: 'odd' })?.state).toBe('none');
  expect(parseGithubCheck({ status: 'COMPLETED' })).toBeUndefined();
});

test('a run or job the GitHub view lists needs a numeric id', () => {
  const run = parseActionRun({ databaseId: 5, displayTitle: 'Fix', status: 'in_progress' });

  expect(githubRun('o/r', run)).toEqual({
    repository: 'o/r',
    id: 5,
    title: 'Fix',
    workflow: '',
    branch: '',
    event: '',
    state: 'running',
    url: '',
    createdAt: '',
  });
  expect(githubRun('o/r', parseActionRun({ databaseId: '5' }))).toBeUndefined();

  expect(
    githubJob(
      parseActionJob(
        { databaseId: 7, name: 'test', status: 'completed', conclusion: 'success', steps: [{}] },
        false,
      ),
    ),
  ).toEqual({ id: 7, name: 'test', state: 'passed', steps: [{ name: '', state: 'running' }] });
  expect(githubJob(parseActionJob({ name: 'test' }, false))).toBeUndefined();
});

test('a workflow run for another head says so before its other fields are checked', () => {
  const head = 'a'.repeat(40);
  const run = { databaseId: 1, name: 'CI', status: 'completed', conclusion: 'success' };

  expect(parseWorkflowRuns([{ ...run, headSha: head }], 'o/r', head)).toMatchObject([
    { id: 1, head, name: 'CI', conclusion: 'success' },
  ]);
  expect(() =>
    parseWorkflowRuns([{ ...run, headSha: 'b'.repeat(40), databaseId: 'x' }], 'o/r', head),
  ).toThrow('GitHub returned workflow runs for a different head.');
  expect(() => parseWorkflowRuns([{ ...run, headSha: 'main' }], 'o/r', head)).toThrow(
    'Invalid GitHub head identity.',
  );
  expect(() =>
    parseWorkflowRuns([{ ...run, headSha: head, databaseId: 'x' }], 'o/r', head),
  ).toThrow('GitHub returned metadata of the wrong shape.');
});

test.each(fixtures.reviews)('$name', ({ event, body, comments, accepts }) => {
  const review = { event: z.parse(z.enum(GITHUB_REVIEW_EVENTS), event), body, comments };

  expect(reviewAccepts(review)).toBe(accepts);
});
