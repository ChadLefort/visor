import * as z from 'zod/mini';

import { JIRA_BROWSE_PATH } from '../jira/jira-panel';
import { CHAT_ID, isTaskKey, LOCAL_TASK_ID } from '../tasks/local-tasks';
import { ExternalLinkSchema, isGithubRepository, plainText } from './external-links';
import type { ExternalLink } from './external-links';

export const CI_LOG_MAX_BYTES = 8 * 1024 * 1024;

export const TicketExternalLinksSchema = z.strictObject({
  ticketId: plainText(200).check(z.minLength(1), z.refine(isTaskKey)),
  identity: z.null(),
  jira: ExternalLinkSchema,
  github: ExternalLinkSchema,
  repository: ExternalLinkSchema,
  linkedJira: z.optional(z.record(z.string(), ExternalLinkSchema)),
});

export type TicketExternalLinks = z.infer<typeof TicketExternalLinksSchema>;

const onGithub = (link: ExternalLink, repo: string) => {
  if (link.state === 'unavailable') return true;

  const url = new URL(link.url);

  return url.hostname === 'github.com' && url.pathname.toLowerCase() === `/${repo}`.toLowerCase();
};

const jiraPathMatches = (ticketId: string, path: string) =>
  CHAT_ID.test(ticketId)
    ? JIRA_BROWSE_PATH.exec(path)?.[0] === path
    : path === `/browse/${ticketId}`;

const pullLinksMatch = ({ github, repository }: TicketExternalLinks) => {
  if (github.state === 'unavailable') {
    if (repository.state === 'unavailable') return true;

    const repo = new URL(repository.url).pathname.slice(1);

    return isGithubRepository(repo) && onGithub(repository, repo);
  }

  const url = new URL(github.url);
  const [, repo, number] = url.pathname.match(/^\/([^/]+\/[^/]+)\/pull\/([1-9]\d*)$/) ?? [];

  return (
    url.hostname === 'github.com' &&
    repo !== undefined &&
    isGithubRepository(repo) &&
    Number.isSafeInteger(Number(number)) &&
    onGithub(repository, repo)
  );
};

const linksMatch = (links: TicketExternalLinks, ticketKey?: string) => {
  if (ticketKey !== undefined && links.ticketId !== ticketKey) return false;

  if (
    links.jira.state === 'available' &&
    (LOCAL_TASK_ID.test(links.ticketId) ||
      !jiraPathMatches(links.ticketId, new URL(links.jira.url).pathname))
  ) {
    return false;
  }

  return pullLinksMatch(links);
};

export const ticketExternalLinksSchema = (ticketKey?: string) =>
  TicketExternalLinksSchema.check(z.refine((links) => linksMatch(links, ticketKey)));
