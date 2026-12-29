import { createHash } from 'node:crypto';

import type { Context } from '@earendil-works/chord/context';
import type { ConversationId, Harness } from '@earendil-works/pi-durable';
import type { ExecutionEnv } from '@earendil-works/pi-durable/env';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';
import { chatTickets } from '@visor/shared/chats/chats';
import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { githubLink, repositoryLink, unavailableLink } from '@visor/shared/ci/external-links';
import type { TicketExternalLinks } from '@visor/shared/ci/view';
import { parsePullUrl } from '@visor/shared/github/github';
import { RequestError } from '@visor/shared/responses';
import { isTicketKey } from '@visor/shared/tasks/local-tasks';

import { runBounded, runInEnvironment } from '~/server/github/commands';
import { JiraSourceLinkDoc } from '~/server/jira/source-links';
import { gitCommand, gitEnvironment } from '~/server/processes/git';
import { hasPull } from '~/server/vm-tickets/allowed';
import type { TicketGrant } from '~/server/vm-tickets/grants';
import type { VmTickets } from '~/server/vm-tickets/tickets';
import { ItemDoc } from '~/server/workflow/documents';
import { pullRequestsOf } from '~/server/workflow/pulls';
import { chatCheckout } from '~/server/workspaces/diff';

import { createCiViewService } from './ci-view';
import type { CiScope, CiViewDependencies } from './ci-view';
import { jiraBrowseLink } from './external-links';
import { createGh, viewPr } from './pull-request';

export type TicketCiDependencies = {
  harness: Pick<Harness, 'snapshot'>;
  resolveOwner: (key: string, context: Context) => Promise<ConversationId>;
  createEnv?: (workspace: string) => ExecutionEnv;
  run?: CiViewDependencies['run'];
  readJobLog: CiViewDependencies['readJobLog'];
  readJiraSite?: (signal?: AbortSignal) => Promise<string | undefined>;
  vmVisors: () => {
    tickets: Pick<VmTickets, 'grantOf'>;
    chatInVm: (key: string) => Promise<Pick<Ticket, 'pullRequest'> | undefined>;
  };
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

const checkoutOf = async (item: Item) =>
  item.workspace ??
  (isChat(item) && item.sourceRepo
    ? await chatCheckout(item.sourceRepo, item.linkedTicket)
    : undefined);

const chosenPull = (item: Item, pull?: string) =>
  pull ? pullRequestsOf(item).find((known) => known.url === pull) : item.pullRequest;

type Commands = {
  createEnv: (workspace: string) => ExecutionEnv;
  run: CiViewDependencies['run'];
};

export const vmPullScope = async (
  { createEnv, run }: Commands,
  { key, grant, url }: { key: string; grant: TicketGrant; url: string },
  context: Context,
  pull?: string,
): Promise<CiScope | undefined> => {
  const pr = hasPull(grant, url) ? parsePullUrl(url) : undefined;

  if (!pr) return undefined;

  const env = createEnv(grant.project);
  const repo = `${pr.owner}/${pr.repo}`;
  const target = await viewPr(createGh(env, repo, grant.project, context, run), repo, pr.number);
  const owner = `vm:${key}`;

  return {
    scopeId: createHash('sha256')
      .update(JSON.stringify([owner, grant.vm, url, target.head]))
      .digest('hex'),
    attemptId: owner,
    ownerId: owner,
    ticketId: key,
    ...(pull ? { pull } : {}),
    binding: {
      workspace: grant.project,
      key,
      repo,
      pr: Number(pr.number),
      expectedHead: target.head,
      expectedBranch: target.branch,
      remote: true,
    },
    env,
  };
};

const vmTicket = async ({ vmVisors }: TicketCiContext, key: string) => {
  const { tickets, chatInVm } = vmVisors();
  const grant = await tickets.grantOf(key);

  if (!grant || !hasPull(grant)) return undefined;

  const shown = (await chatInVm(key))?.pullRequest?.url;
  const newest = grant.branches.findLast(({ pull }) => pull !== undefined)?.pull;
  const url = shown !== undefined && hasPull(grant, shown) ? shown : newest;

  return url === undefined ? undefined : { grant, url };
};

const resolveScope = async (
  dependencies: TicketCiContext,
  key: string,
  context: Context,
  pull?: string,
): Promise<CiScope | undefined> => {
  const inVm = await vmTicket(dependencies, key);

  if (inVm) {
    return vmPullScope(
      dependencies,
      { key, grant: inVm.grant, url: pull ?? inVm.url },
      context,
      pull,
    );
  }

  const { owner, item } = await itemFor(dependencies, key, context);
  const url = chosenPull(item, pull)?.url;
  const pr = url ? parsePullUrl(url) : undefined;
  const checkout = await checkoutOf(item);
  const current = url === item.pullRequest?.url;

  if (!pr || (current && !checkout)) return undefined;

  const cwd = checkout ?? process.cwd();
  const env = dependencies.createEnv(cwd);
  const repo = `${pr.owner}/${pr.repo}`;

  const target = current
    ? await localHead(dependencies, env, cwd, item.branch, context)
    : await viewPr(createGh(env, repo, cwd, context, dependencies.run), repo, pr.number);

  return {
    scopeId: createHash('sha256')
      .update(JSON.stringify([owner, url, target.head]))
      .digest('hex'),
    attemptId: `${owner}:${item.stage}`,
    ownerId: String(owner),
    ticketId: key,
    ...(pull ? { pull } : {}),
    binding: {
      workspace: cwd,
      key,
      repo,
      pr: Number(pr.number),
      expectedHead: target.head,
      expectedBranch: target.branch,
      ...(current ? {} : { remote: true as const }),
    },
    env,
  };
};

const pullLinks = (key: string, url: string | undefined): TicketExternalLinks => {
  const pr = url ? parsePullUrl(url) : undefined;
  const repo = pr ? `${pr.owner}/${pr.repo}` : '';

  return {
    ticketId: key,
    identity: null,
    jira: unavailableLink('This is a local task.'),
    github: pr
      ? githubLink(url, repo, { pr: Number(pr.number) })
      : unavailableLink('No pull request yet.'),
    repository: pr ? repositoryLink(repo) : unavailableLink('No repository link yet.'),
  };
};

const readLinks = async (
  dependencies: TicketCiContext,
  key: string,
  context: Context,
): Promise<TicketExternalLinks> => {
  const inVm = await vmTicket(dependencies, key);

  if (inVm) {
    const links = pullLinks(key, inVm.url);

    if (!isTicketKey(key)) return links;

    const site = await dependencies.readJiraSite?.(context.abortSignal);

    return { ...links, jira: jiraBrowseLink(key, { key }, site) };
  }

  const { owner, item } = await itemFor(dependencies, key, context);
  const result = pullLinks(key, item.pullRequest?.url);

  if (isChat(item)) {
    const tickets = chatTickets(item);

    const site = tickets.length
      ? await dependencies.readJiraSite?.(context.abortSignal)
      : undefined;

    const link = (linked: string) => jiraBrowseLink(linked, { key: linked }, site);

    if (item.linkedTicket) result.jira = link(item.linkedTicket.key);

    if (tickets.length) {
      result.linkedJira = Object.fromEntries(tickets.map(({ key }) => [key, link(key)]));
    }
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
    run: readers.run,
    readJobLog: dependencies.readJobLog,
  });

  return {
    ci,
    links: (key: string, context: Context) => readLinks(readers, key, context),
    close: () => ci.close(),
  };
};

export type TicketCiReaders = ReturnType<typeof createTicketCiReaders>;
