import { createHash } from 'node:crypto';

import type { Context } from '@earendil-works/chord/context';
import type { ConversationId, Harness } from '@earendil-works/pi-durable';
import type { ExecutionEnv } from '@earendil-works/pi-durable/env';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';
import { chatTickets } from '@visor/shared/chats';
import { githubLink, repositoryLink, unavailableLink } from '@visor/shared/ci/external-links';
import type { TicketExternalLinks } from '@visor/shared/ci/view';
import { PULL_REQUEST_URL } from '@visor/shared/github';
import { RequestError } from '@visor/shared/responses';
import { isChat } from '@visor/shared/types';

import { runBounded, runInEnvironment } from '@/server/github/commands';
import { JiraSourceLinkDoc } from '@/server/jira/source-links';
import { gitCommand, gitEnvironment } from '@/server/processes/git';
import { ItemDoc } from '@/server/workflow/documents';
import { pullRequestsOf } from '@/server/workflow/pulls';
import { chatCheckout } from '@/server/workspaces/diff';

import { type CiScope, type CiViewDependencies, createCiViewService } from './ci-view';
import { jiraBrowseLink } from './external-links';

export type TicketCiDependencies = {
  harness: Pick<Harness, 'snapshot'>;
  resolveOwner: (key: string, context: Context) => Promise<ConversationId>;
  createEnv?: (workspace: string) => ExecutionEnv;
  run?: CiViewDependencies['run'];
  readJobLog: CiViewDependencies['readJobLog'];
  readJiraSite?: (signal?: AbortSignal) => Promise<string | undefined>;
};

type TicketCiContext = TicketCiDependencies & {
  run: NonNullable<TicketCiDependencies['run']>;
  createEnv: NonNullable<TicketCiDependencies['createEnv']>;
};

const itemFor = async (dependencies: TicketCiContext, key: string, context: Context) => {
  const owner = await dependencies.resolveOwner(key, context);
  const item = (await dependencies.harness.snapshot(ItemDoc, owner, context))?.item;

  if (!item || item.key !== key) throw new RequestError('not-found', 'Ticket not found.');

  return { owner, item };
};

// What GitHub says a pull request's head is, for one the worktree doesn't hold: an earlier part,
// or one in another repository.
const githubHead = async (
  dependencies: TicketCiContext,
  env: ReturnType<TicketCiContext['createEnv']>,
  cwd: string,
  repo: string,
  number: string,
  context: Context,
) => {
  const { stdout } = await runBounded(
    env,
    [
      'gh',
      'pr',
      'view',
      number,
      '--repo',
      `github.com/${repo}`,
      '--json',
      'headRefOid,headRefName',
    ],
    { cwd, context, run: dependencies.run, timeout: 30 },
  );

  const read = JSON.parse(stdout) as { headRefOid?: unknown; headRefName?: unknown };

  if (typeof read.headRefOid !== 'string' || typeof read.headRefName !== 'string') return undefined;

  return { head: read.headRefOid, branch: read.headRefName };
};

// What the worktree says its pull request's head is: the last pushed commit of its branch, so a
// committed but unpushed repair still shows the checks it would run.
const localHead = async (
  dependencies: TicketCiContext,
  env: ReturnType<TicketCiContext['createEnv']>,
  cwd: string,
  branch: string | undefined,
  context: Context,
) => {
  const git = async (args: string[]) =>
    (
      await runBounded(env, gitCommand(args), {
        cwd,
        context,
        run: dependencies.run,
        timeout: 30,
        environment: gitEnvironment(),
      })
    ).stdout.trim();

  const head = branch ?? (await git(['rev-parse', '--abbrev-ref', 'HEAD']));

  return {
    branch: head,
    head:
      (await git(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${head}`])) ||
      (await git(['rev-parse', 'HEAD'])),
  };
};

type Item = Awaited<ReturnType<typeof itemFor>>['item'];

// A chat that never moved into a worktree reads checks where its diff comes from: the worktree its
// agent made for the linked ticket, or else the folder it works in.
const checkoutOf = async (item: Item) =>
  item.workspace ??
  (isChat(item) && item.sourceRepo
    ? await chatCheckout(item.sourceRepo, item.linkedTicket)
    : undefined);

// Only the conversation's own pull requests: the current one unless another is named.
const chosenPull = (item: Item, pull?: string) =>
  pull ? pullRequestsOf(item).find((known) => known.url === pull) : item.pullRequest;

const resolveScope = async (
  dependencies: TicketCiContext,
  key: string,
  context: Context,
  pull?: string,
): Promise<CiScope | undefined> => {
  const { owner, item } = await itemFor(dependencies, key, context);
  const pr = chosenPull(item, pull)?.url.match(PULL_REQUEST_URL);
  const checkout = await checkoutOf(item);
  const current = pr?.[0] === item.pullRequest?.url;

  if (!pr || (current && !checkout)) return undefined;

  const cwd = checkout ?? process.cwd();
  const env = dependencies.createEnv(cwd);

  const target = current
    ? await localHead(dependencies, env, cwd, item.branch, context)
    : await githubHead(dependencies, env, cwd, `${pr[1]}/${pr[2]}`, pr[3] ?? '', context);

  if (!target) return undefined;

  return {
    scopeId: createHash('sha256')
      .update(JSON.stringify([owner, pr[0], target.head]))
      .digest('hex'),
    attemptId: `${owner}:${item.stage}`,
    ownerId: String(owner),
    ticketId: key,
    ...(pull ? { pull } : {}),
    binding: {
      workspace: cwd,
      key,
      repo: `${pr[1]}/${pr[2]}`,
      pr: Number(pr[3]),
      expectedHead: target.head,
      expectedBranch: target.branch,
      ...(current ? {} : { remote: true as const }),
    },
    env,
  };
};

const readLinks = async (
  dependencies: TicketCiContext,
  key: string,
  context: Context,
): Promise<TicketExternalLinks> => {
  const { owner, item } = await itemFor(dependencies, key, context);
  const pr = item.pullRequest?.url.match(PULL_REQUEST_URL);

  const result: TicketExternalLinks = {
    ticketId: key,
    identity: null,
    jira: unavailableLink('This is a local task.'),
    github: unavailableLink('No pull request yet.'),
    repository: unavailableLink('No repository link yet.'),
  };

  if (pr) {
    result.github = githubLink(pr[0], `${pr[1]}/${pr[2]}`, { pr: Number(pr[3]) });
    result.repository = repositoryLink(`${pr[1]}/${pr[2]}`);
  }

  if (isChat(item)) {
    const tickets = chatTickets(item);

    const site = tickets.length
      ? await dependencies.readJiraSite?.(context.abortSignal)
      : undefined;

    const link = (linked: string) => jiraBrowseLink(linked, { key: linked }, site);

    if (item.linkedTicket) result.jira = link(item.linkedTicket.key);

    if (tickets.length)
      result.linkedJira = Object.fromEntries(tickets.map(({ key }) => [key, link(key)]));
  } else if (item.source === 'jira') {
    const source = await dependencies.harness.snapshot(JiraSourceLinkDoc, owner, context);

    result.jira =
      source?.link?.state === 'available'
        ? jiraBrowseLink(key, { key, url: source.link.url })
        : jiraBrowseLink(key, { key }, await dependencies.readJiraSite?.(context.abortSignal));
  }

  return result;
};

export const createTicketCiReaders = (dependencies: TicketCiDependencies) => {
  const readers: TicketCiContext = {
    ...dependencies,
    run: dependencies.run ?? runInEnvironment,
    createEnv: dependencies.createEnv ?? ((cwd: string) => new NodeExecutionEnv({ cwd })),
  };

  const ci = createCiViewService({
    resolveScope: (key, context, pull) => resolveScope(readers, key, context, pull),
    run: dependencies.run,
    readJobLog: dependencies.readJobLog,
  });

  return {
    ci,
    links: (key: string, context: Context) => readLinks(readers, key, context),
    close: () => ci.close(),
  };
};

export type TicketCiReaders = ReturnType<typeof createTicketCiReaders>;
