import type { GithubPullDetail } from '@visor/shared/github/github';
import { RequestError } from '@visor/shared/responses';

import type { GhCommand } from '~/server/github/commands';
import { readPanelJobLog, readPull } from '~/server/github/panel-reads';
import type { GithubFetch } from '~/server/github/rest';
import type { TicketAnswer, TicketAskOf } from '~/server/vm-tickets/ticket-asks';

const NAME = 300;
const REVIEW = 4000;
const MOST = 200;
const LOG = 100_000;

const named = (name: string, otherwise: string) => name.slice(0, NAME) || otherwise;

type Pull = TicketAnswer<'pull'>;

type PullParts = { owner: string; repo: string; number: string };

const reviewsOf = ({ comments, threads }: GithubPullDetail): Pull['reviews'] =>
  [
    ...threads.flatMap(({ path, line, resolved, comments: said }) =>
      said.map(({ author, body }) => ({
        author,
        body,
        state: resolved ? 'resolved' : 'open',
        path: path.slice(0, 4096),
        line,
      })),
    ),
    ...comments.flatMap(({ author, body, review }) =>
      review ? [{ author, body, state: review }] : [],
    ),
  ]
    .slice(-MOST)
    .map((review) => ({
      ...review,
      author: named(review.author, 'ghost'),
      body: review.body.slice(0, REVIEW),
    }));

export const readTicketPull = async (
  command: GhCommand,
  { owner, repo, number }: PullParts,
): Promise<Pull> => {
  const { detail } = await readPull(command, `${owner}/${repo}`, Number(number));

  return {
    state: detail.pull.state,
    head: detail.merge.head,
    checks: detail.checks.slice(0, MOST).map(({ name, workflow, state, runId, jobId }) => ({
      name: named(workflow ? `${workflow}/${name}` : name, 'check'),
      state,
      failed: state === 'failed',
      ...(runId && jobId ? { job: { run: runId, job: jobId } } : {}),
    })),
    reviews: reviewsOf(detail),
  };
};

type Reads = { command: GhCommand; github: GithubFetch };

export const readTicketLog = async (
  { command, github }: Reads,
  { owner, repo, number }: PullParts,
  { run, job }: Pick<TicketAskOf<'log'>, 'run' | 'job'>,
): Promise<TicketAnswer<'log'>> => {
  const repository = `${owner}/${repo}`;
  const { detail } = await readPull(command, repository, Number(number));
  const check = detail.checks.find(({ runId, jobId }) => runId === run && jobId === job);

  if (!check || detail.pull.state === 'merged' || detail.pull.state === 'closed') {
    throw new RequestError(
      'invalid-request',
      'That job isn’t one of the last commit of this open pull request. Read the pull request again.',
    );
  }

  if (check.state === 'running') {
    throw new RequestError('invalid-request', 'The log is ready when the job finishes.');
  }

  return { log: (await readPanelJobLog(github, repository, job)).text.slice(-LOG) };
};
