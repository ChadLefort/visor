import { splitRepository } from '@visor/shared/github/github';
import type {
  GithubLabelChange,
  GithubMergeInput,
  GithubMergeResult,
  GithubRerunInput,
  GithubReviewerChange,
  GithubReviewInput,
} from '@visor/shared/github/github';
import { RequestError } from '@visor/shared/responses';
import type * as z from 'zod/mini';

import type { GhCommand } from './commands';
import { GithubFailure, githubReason } from './failures';
import { GithubError, githubError, graphql, read, readRun } from './panel-reads';
import { MergeAnswerSchema, ReadySchema, ThreadNodeSchema } from './panel-schema';

export const markViewed = (command: GhCommand, id: string, path: string, viewed: boolean) =>
  write(command, [
    'api',
    'graphql',
    '-f',
    `query=mutation ($id: ID!, $path: String!) { ${viewed ? 'markFileAsViewed' : 'unmarkFileAsViewed'}(input: { pullRequestId: $id, path: $path }) { clientMutationId } }`,
    '-f',
    `id=${id}`,
    '-f',
    `path=${path}`,
  ]);

const write = async (command: GhCommand, args: string[], input?: string) => {
  try {
    await command(args, { input });
  } catch (error) {
    throw githubError(error, { change: true });
  }
};

export const comment = (command: GhCommand, repository: string, number: number, body: string) =>
  write(command, ['pr', 'comment', String(number), '--repo', repository, '--body', body]);

export const ready = async (
  command: GhCommand,
  repository: string,
  number: number,
  draft = false,
) => {
  const { owner, name } = splitRepository(repository);

  const data = await graphql(
    command,
    ReadySchema,
    `
      query ($owner: String!, $name: String!, $number: Int!) {
        repository(owner: $owner, name: $name) {
          pullRequest(number: $number) {
            state
            isDraft
            viewerCanUpdate
          }
        }
      }
    `,
    { owner, name, number },
  );

  const pull = data.repository.pullRequest;

  if (pull.viewerCanUpdate !== true || pull.state !== 'OPEN' || pull.isDraft !== !draft) {
    throw new RequestError(
      'stale',
      draft
        ? 'Only an editable open non-draft pull request can be converted to draft. Refresh the pull request.'
        : 'Only an editable open draft can be marked ready for review. Refresh the pull request.',
    );
  }

  await write(command, [
    'pr',
    'ready',
    String(number),
    '--repo',
    repository,
    ...(draft ? ['--undo'] : []),
  ]);
};

type ThreadNode = z.output<typeof ThreadNodeSchema>['node'];

const THREAD_CHANGES = {
  resolve: {
    allowed: (node: ThreadNode) => node.isResolved !== true && node.viewerCanResolve === true,
    refusal: 'Only an open thread on this pull request can be resolved.',
    mutation:
      'mutation ($id: ID!) { resolveReviewThread(input: { threadId: $id }) { thread { isResolved } } }',
  },
  unresolve: {
    allowed: (node: ThreadNode) => node.isResolved === true && node.viewerCanUnresolve === true,
    refusal: 'Only a resolved thread on this pull request can be reopened.',
    mutation:
      'mutation ($id: ID!) { unresolveReviewThread(input: { threadId: $id }) { thread { isResolved } } }',
  },
  reply: {
    allowed: (node: ThreadNode) => node.viewerCanReply === true,
    refusal: 'Only a thread on this pull request that takes replies can be answered.',
    mutation:
      'mutation ($id: ID!, $body: String!) { addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $id, body: $body }) { comment { id } } }',
  },
};

type ThreadChange = keyof typeof THREAD_CHANGES;

// oxlint-disable-next-line visor/comments -- GitHub thread ids are global
// A thread id names it anywhere on GitHub, so it's checked to belong to this pull request first.
export const changeThread = async (
  command: GhCommand,
  repository: string,
  number: number,
  thread: string,
  change: ThreadChange,
  fields: string[] = [],
) => {
  const data = await graphql(
    command,
    ThreadNodeSchema,
    `
      query ($id: ID!) {
        node(id: $id) {
          ... on PullRequestReviewThread {
            isResolved
            viewerCanResolve
            viewerCanUnresolve
            viewerCanReply
            pullRequest {
              number
              repository {
                nameWithOwner
              }
            }
          }
        }
      }
    `,
    { id: thread },
  );

  const { node } = data;
  const pull = node.pullRequest;
  const owner = pull.repository.nameWithOwner;
  const { allowed, refusal, mutation } = THREAD_CHANGES[change];

  if (
    pull.number !== number ||
    owner.toLowerCase() !== repository.toLowerCase() ||
    !allowed(node)
  ) {
    throw new RequestError('stale', `${refusal} Refresh the pull request.`);
  }

  await write(command, [
    'api',
    'graphql',
    '-f',
    `query=${mutation}`,
    '-f',
    `id=${thread}`,
    ...fields,
  ]);
};

// Closing leaves the branch alone. GitHub refuses to close or reopen a merged pull request, and to
// reopen one whose branch is gone.
export const setState = (
  command: GhCommand,
  repository: string,
  number: number,
  state: 'open' | 'closed',
) =>
  write(
    command,
    ['api', '--method', 'PATCH', `repos/${repository}/pulls/${number}`, '--input', '-'],
    JSON.stringify({ state }),
  );

export const describe = (command: GhCommand, repository: string, number: number, body: string) =>
  write(
    command,
    ['api', '--method', 'PATCH', `repos/${repository}/pulls/${number}`, '--input', '-'],
    JSON.stringify({ body }),
  );

export const review = (
  command: GhCommand,
  repository: string,
  number: number,
  input: GithubReviewInput,
) =>
  write(
    command,
    ['api', '--method', 'POST', `repos/${repository}/pulls/${number}/reviews`, '--input', '-'],
    // Pinned to the commit the owner saw, so a push since doesn't get approved or move the comments.
    JSON.stringify({
      event: input.event,
      commit_id: input.head,
      ...(input.body ? { body: input.body } : {}),
      comments: input.comments.map((item) => ({
        path: item.path,
        body: item.body,
        side: item.side === 'old' ? 'LEFT' : 'RIGHT',
        line: item.end,
        ...(item.start < item.end
          ? {
              start_line: item.start,
              start_side: item.side === 'old' ? 'LEFT' : 'RIGHT',
            }
          : {}),
      })),
    }),
  );

const MERGE_WAIT_MS = 60_000;
const MERGE_POLL_MS = 1000;

const mergeAnswer = (value: unknown) => {
  const { status, details } = MergeAnswerSchema.parse(value);

  return { status, uuid: details.uuid, message: details.message };
};

const mayPass = (error: unknown) => {
  const cause = error instanceof GithubError ? error.cause : undefined;

  return !(cause instanceof GithubFailure) || cause.kind === 'offline' || cause.kind === 'slow';
};

// Through the API rather than `gh pr merge`, which can touch a local checkout. The asynchronous
// merge is the one GitHub takes for a stack, and merges the open pull requests below this one with
// it. GitHub refuses it if the head moved past the commit the owner saw, and checks its rules only
// once it runs, so Visor waits a while to tell the owner how it went.
export const merge = async (
  command: GhCommand,
  repository: string,
  number: number,
  input: GithubMergeInput,
): Promise<GithubMergeResult> => {
  const path = `repos/${repository}/pulls/${number}/merge-async`;
  let answer: ReturnType<typeof mergeAnswer>;

  try {
    answer = mergeAnswer(
      JSON.parse(
        await command(['api', '--method', 'PUT', path, '--input', '-'], {
          input: JSON.stringify({
            merge_method: input.method.toLowerCase(),
            merge_action: 'direct_merge',
            sha: input.head,
            ...(input.bypass ? { bypass_rules: true } : {}),
          }),
        }),
      ),
    );
  } catch (error) {
    throw githubError(error, { change: true });
  }

  const until = Date.now() + MERGE_WAIT_MS;

  while (answer.status === 'pending' && answer.uuid && Date.now() < until) {
    await Bun.sleep(MERGE_POLL_MS);

    try {
      answer = mergeAnswer(await read(command, ['api', `${path}/${answer.uuid}`]));
    } catch (error) {
      if (!mayPass(error)) break;
    }
  }

  if (answer.status === 'failed') {
    throw githubError(new GithubFailure('other', githubReason(answer.message) || undefined), {
      change: true,
    });
  }

  return {
    status: answer.status === 'merged' || answer.status === 'enqueued' ? answer.status : 'pending',
  };
};

// Asking someone who has reviewed is how GitHub asks again. Only an open request can be taken off;
// a review already given stays.
export const changeReviewer = (
  command: GhCommand,
  repository: string,
  number: number,
  { action, login, team }: GithubReviewerChange,
) =>
  write(
    command,
    [
      'api',
      '--method',
      action === 'request' ? 'POST' : 'DELETE',
      `repos/${repository}/pulls/${number}/requested_reviewers`,
      '--input',
      '-',
    ],
    JSON.stringify(team ? { team_reviewers: [team] } : { reviewers: [login] }),
  );

// Labels live on the pull request's issue. GitHub keeps a label's name as typed, so removing one
// names it in the path, escaped.
export const changeLabel = (
  command: GhCommand,
  repository: string,
  number: number,
  { action, name }: GithubLabelChange,
) =>
  action === 'add'
    ? write(
        command,
        ['api', '--method', 'POST', `repos/${repository}/issues/${number}/labels`, '--input', '-'],
        JSON.stringify({ labels: [name] }),
      )
    : write(command, [
        'api',
        '--method',
        'DELETE',
        `repos/${repository}/issues/${number}/labels/${encodeURIComponent(name)}`,
      ]);

export const rerunJob = (command: GhCommand, repository: string, job: number) =>
  write(command, ['api', '--method', 'POST', `repos/${repository}/actions/jobs/${job}/rerun`]);

export const rerunRun = async (
  command: GhCommand,
  repository: string,
  id: number,
  { mode }: GithubRerunInput,
) => {
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new RequestError('invalid-request', 'Choose a valid workflow run.');
  }

  const { run, jobs } = await readRun(command, repository, id);

  if (
    run.state === 'running' ||
    (mode === 'failed' && run.state !== 'failed' && !jobs.some((job) => job.state === 'failed'))
  ) {
    throw new RequestError(
      'stale',
      'Refresh checks before re-running this workflow. It must be finished and have failed jobs for a failed-job re-run.',
    );
  }

  await write(command, [
    'api',
    '--method',
    'POST',
    `repos/${repository}/actions/runs/${id}/${mode === 'failed' ? 'rerun-failed-jobs' : 'rerun'}`,
  ]);
};
