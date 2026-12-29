import { afterEach, expect, it } from 'bun:test';

import type { JiraIssueDetail, JiraTransition } from '@visor/shared/jira/jira-panel';
import * as z from 'zod/mini';

import { TicketAnswers } from '~/server/vm-tickets/ticket-asks';

import { closeBranches, KEY, openBranches, PULL } from './branches.fixture';

afterEach(closeBranches);

const HEAD = 'c'.repeat(40);

const pullAnswer = (reviewThreads: object[], reviews: object[]) => ({
  data: {
    viewer: { login: 'owner' },
    repository: {
      pullRequest: {
        number: 7,
        title: 'The cart remembers',
        url: PULL,
        state: 'OPEN',
        headRefOid: HEAD,
        headRefName: 'PROJ-1-cart',
        baseRefName: 'main',
        repository: { nameWithOwner: 'Acme/Shop' },
        reviewThreads: { nodes: reviewThreads },
        reviews: { nodes: reviews },
        comments: { nodes: [{ author: { login: 'eve' }, body: 'Not a review' }] },
        checks: {
          nodes: [
            {
              commit: {
                statusCheckRollup: {
                  contexts: {
                    nodes: [
                      {
                        name: 'test',
                        status: 'COMPLETED',
                        conclusion: 'FAILURE',
                        detailsUrl: 'https://github.com/Acme/Shop/actions/runs/11/job/22',
                      },
                      { context: 'x'.repeat(500), state: 'SUCCESS' },
                    ],
                  },
                },
              },
            },
          ],
        },
      },
    },
  },
});

it('reads a pull request’s checks and reviews, cut to what an answer holds', async () => {
  const { work, granted, onGithub } = await openBranches();

  const thread = (body: string, isResolved: boolean) => ({
    path: 'a.ts',
    line: 3,
    isResolved,
    comments: { nodes: [{ author: { login: 'ana' }, body }] },
  });

  onGithub.state.answer = pullAnswer(
    [thread('Done', true), thread('y'.repeat(60_000), false)],
    [{ author: null, body: 'Please fix', state: 'CHANGES_REQUESTED' }],
  );

  const read = await work.answers.pull({ action: 'pull', key: KEY, pull: PULL }, await granted());

  expect(z.parse(TicketAnswers.pull, read)).toEqual(read);
  expect(read).toMatchObject({ state: 'open', head: HEAD });
  expect(read.checks).toEqual([
    { name: 'test', state: 'failed', failed: true, job: { run: 11, job: 22 } },
    { name: 'x'.repeat(300), state: 'passed', failed: false },
  ]);
  expect(read.reviews).toEqual([
    { author: 'ana', body: 'Done', state: 'resolved', path: 'a.ts', line: 3 },
    { author: 'ana', body: 'y'.repeat(4000), state: 'open', path: 'a.ts', line: 3 },
    { author: 'ghost', body: 'Please fix', state: 'changes' },
  ]);
});

it('reads the log of a job only while it is one of the open pull request’s checks', async () => {
  const read: string[] = [];

  const { work, granted, onGithub } = await openBranches({
    githubFetch: async (path) => {
      read.push(path);

      return path.endsWith('/logs')
        ? new Response('2026-12-28T10:00:00Z it broke\n')
        : Response.json({ name: 'test', steps: [] });
    },
  });

  const answer = pullAnswer([], []);

  onGithub.state.answer = answer;

  const log = async (job: number) =>
    work.answers.log({ action: 'log', key: KEY, pull: PULL, run: 11, job }, await granted());

  expect((await log(22)).log).toContain('it broke');
  expect(read).toEqual(['repos/Acme/Shop/actions/jobs/22', 'repos/Acme/Shop/actions/jobs/22/logs']);

  await expect(log(23)).rejects.toThrow('isn’t one of the last commit');
  answer.data.repository.pullRequest.state = 'MERGED';
  await expect(log(22)).rejects.toThrow('isn’t one of the last commit');
  expect(read).toHaveLength(2);
});

const jiraWith = (status: string, transitions: JiraTransition[]) => {
  const moved: string[] = [];

  return {
    moved,
    jira: {
      issue: async (): Promise<Partial<JiraIssueDetail>> => ({
        summary: 'Fix the cart',
        status,
        description: 'z'.repeat(40_000),
      }),
      transitions: async () => transitions,
      transition: async (key: string, id: string) => void moved.push(`${key}:${id}`),
    },
  };
};

const REVIEW: JiraTransition = {
  id: '31',
  name: 'Send on',
  status: 'In Review',
  statusCategory: 'indeterminate',
};

it('reads the ticket’s Jira issue, and moves it by the status it ends in', async () => {
  const { jira, moved } = jiraWith('In Progress', [
    { ...REVIEW, id: '11', name: 'In Review', status: 'Done' },
    REVIEW,
  ]);

  const { work, granted } = await openBranches({ jira });
  const grant = await granted();
  const issue = await work.answers.issue({ action: 'issue', key: KEY, issue: KEY }, grant);

  expect(z.parse(TicketAnswers.issue, issue)).toMatchObject({
    summary: 'Fix the cart',
    status: 'In Progress',
  });

  const move = (to: string) =>
    work.answers.move({ action: 'move', key: KEY, issue: KEY, to }, grant);

  expect(await move('in review')).toEqual({ status: 'In Review' });
  expect(moved).toEqual([`${KEY}:31`]);
  await expect(move('Shipped')).rejects.toThrow('It can move to: Done, In Review.');
  expect(moved).toHaveLength(1);
});

it('says that the owner has no Jira login here', async () => {
  const { work, granted } = await openBranches();

  await expect(
    work.answers.issue({ action: 'issue', key: KEY, issue: KEY }, await granted()),
  ).rejects.toThrow('isn’t connected to Jira');
});
