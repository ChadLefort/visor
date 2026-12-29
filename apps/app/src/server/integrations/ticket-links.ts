import type { Context } from '@earendil-works/chord/context';
import type { ConversationId, Harness } from '@earendil-works/pi-durable';
import { chatTickets } from '@visor/shared/chats/chats';
import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { githubLink, repositoryLink, unavailableLink } from '@visor/shared/ci/external-links';
import type { TicketExternalLinks } from '@visor/shared/ci/view';
import { parsePullUrl } from '@visor/shared/github/github';
import { RequestError } from '@visor/shared/responses';
import { isTicketKey } from '@visor/shared/tasks/local-tasks';

import { JiraSourceLinkDoc } from '~/server/jira/source-links';
import { hasPull } from '~/server/vm-tickets/allowed';
import type { VmTickets } from '~/server/vm-tickets/tickets';
import { ItemDoc } from '~/server/workflow/documents';

import { jiraBrowseLink } from './external-links';

type TicketLinkDependencies = {
  harness: Pick<Harness, 'snapshot'>;
  resolveOwner: (key: string, context: Context) => Promise<ConversationId>;
  readJiraSite?: (signal?: AbortSignal) => Promise<string | undefined>;
  vmVisors: () => {
    tickets: Pick<VmTickets, 'grantOf'>;
    chatInVm: (key: string) => Promise<Pick<Ticket, 'pullRequest'> | undefined>;
  };
};

const itemFor = async (dependencies: TicketLinkDependencies, key: string, context: Context) => {
  const owner = await dependencies.resolveOwner(key, context);
  const item = (await dependencies.harness.snapshot(ItemDoc, owner, context))?.item;

  if (!item || item.key !== key) throw new RequestError('not-found', 'Ticket not found.');

  return { owner, item };
};

const vmTicket = async ({ vmVisors }: TicketLinkDependencies, key: string) => {
  const { tickets, chatInVm } = vmVisors();
  const grant = await tickets.grantOf(key);

  if (!grant || !hasPull(grant)) return undefined;

  const shown = (await chatInVm(key))?.pullRequest?.url;
  const newest = grant.branches.findLast(({ pull }) => pull !== undefined)?.pull;
  const url = shown !== undefined && hasPull(grant, shown) ? shown : newest;

  return url === undefined ? undefined : { url };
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
  dependencies: TicketLinkDependencies,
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

export const createTicketLinks =
  (dependencies: TicketLinkDependencies) =>
  (key: string, context: Context): Promise<TicketExternalLinks> =>
    readLinks(dependencies, key, context);

export type TicketLinks = ReturnType<typeof createTicketLinks>;
