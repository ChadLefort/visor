import { isArchived } from '@visor/shared/chats/archive';
import { chatTickets } from '@visor/shared/chats/chats';
import { isChat, waitsOnOwner } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { parsePullUrl, pullId } from '@visor/shared/github/github';
import type { GithubPulls } from '@visor/shared/github/github';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { boardStage, JIRA_END_STAGES } from '@visor/shared/jira/jira-panel';
import type { JiraBoard, JiraIssue, JiraStage } from '@visor/shared/jira/jira-panel';

import { pinnedKeys } from '~/web/pins/hooks';

export type Reason = { key: string; reason: string };

const SHIPPED = new Set<JiraStage | undefined>(JIRA_END_STAGES);

const shipped = (board: JiraBoard, issue: JiraIssue) =>
  SHIPPED.has(boardStage(board, issue)) || issue.statusCategory === 'done';

const jiraKeys = (item: Ticket) =>
  item.source === 'jira' && !item.linkedTicket
    ? [item.key]
    : chatTickets(item).map(({ key }) => key);

const chatPull = (item: Ticket) => {
  if (!isChat(item) || jiraKeys(item).length || !item.pullRequest) return undefined;

  const pull = parsePullUrl(item.pullRequest.url);

  return pull && `${pull.owner}/${pull.repo}#${pull.number}`;
};

// Only what's done with the owner for now; the server checks again.
const candidates = (items: readonly Ticket[]) =>
  items.filter(
    (item) =>
      !isArchived(item) && item.status !== 'running' && !item.failure && !waitsOnOwner(item),
  );

const pullIds = (pulls: GithubPulls | undefined) => new Set((pulls?.authored ?? []).map(pullId));

export const pullsToSettle = (items: readonly Ticket[], open: GithubPulls | undefined) => {
  if (!open) return false;

  const ids = pullIds(open);

  return candidates(items).some((item) => {
    const pull = chatPull(item);

    return pull !== undefined && !ids.has(pull);
  });
};

export const archiveCandidates = (dashboard: Dashboard) => {
  const pinned = pinnedKeys(dashboard.pins);

  return candidates(conversationsOf(dashboard)).filter((item) => !pinned.has(item.key));
};

export const autoArchiveReasons = (
  items: readonly Ticket[],
  {
    board,
    issues,
    merged,
  }: { board: JiraBoard; issues?: readonly JiraIssue[]; merged?: GithubPulls },
): Reason[] => {
  const keyed = new Map(issues?.map((issue) => [issue.key, issue]));
  const landed = pullIds(merged);

  return candidates(items).flatMap((item): Reason[] => {
    const [key, ...others] = jiraKeys(item);
    const issue = key ? keyed.get(key) : undefined;

    // A chat about several tickets waits until each the board lists has shipped. One it doesn't
    // list, like a sub-task or another project's ticket, can't hold it back for good.
    const done = (ticket: JiraIssue | undefined) => ticket !== undefined && shipped(board, ticket);
    const unlisted = (other: string) => !keyed.has(other);

    if (key) {
      return done(issue) && others.every((other) => unlisted(other) || done(keyed.get(other)))
        ? [{ key: item.key, reason: `jira:${key}:${issue?.status}` }]
        : [];
    }

    const pull = chatPull(item);

    return pull && landed.has(pull) ? [{ key: item.key, reason: `pull:${pull}:merged` }] : [];
  });
};
