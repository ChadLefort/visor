import type { Context } from '@earendil-works/chord/context';
import type { GithubPullDetail } from '@visor/shared/github/github';
import { RequestError } from '@visor/shared/responses';

import type { GhCommand } from '~/server/github/commands';
import { readPull } from '~/server/github/panel-reads';
import { CiViewError } from '~/server/integrations/ci-view';
import type { createCiViewService } from '~/server/integrations/ci-view';
import type { TicketAnswer, TicketAskOf } from '~/server/vm-tickets/ticket-asks';

const NAME = 300;
const REVIEW = 4000;
const MOST = 200;
const LOG = 100_000;

const named = (name: string, otherwise: string) => name.slice(0, NAME) || otherwise;

type Pull = TicketAnswer<'pull'>;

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
  { owner, repo, number }: { owner: string; repo: string; number: string },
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

export const readTicketLog = async (
  ci: Pick<ReturnType<typeof createCiViewService>, 'log'>,
  { key, run, job, pull }: TicketAskOf<'log'>,
  context: Context,
): Promise<TicketAnswer<'log'>> => {
  const view = await ci.log(key, run, job, context, { pull }).catch((error: unknown) => {
    if (error instanceof CiViewError && error.code === 'stale') {
      throw new RequestError(
        'invalid-request',
        'That job isn’t one of the last commit of this open pull request. Read the pull request again.',
      );
    }

    throw error;
  });

  if (view.state !== 'available') throw new RequestError('invalid-request', view.reason);

  return { log: view.text.slice(-LOG) };
};
