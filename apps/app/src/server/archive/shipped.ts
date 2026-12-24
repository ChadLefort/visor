import { getLogger } from '@logtape/logtape';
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
import { QUERY_TIMING } from '@visor/shared/streams/query-timing';

import { createPromiseCache } from '~/server/cache/promises';
import type { NeedsService } from '~/server/needs/service';

import type { ArchiveReason } from './archive';

const logger = getLogger(['visor', 'archive']);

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

// Only what's done with the owner for now; `autoArchive` checks again.
const candidates = (items: readonly Ticket[]) =>
  items.filter(
    (item) =>
      !isArchived(item) && item.status !== 'running' && !item.failure && !waitsOnOwner(item),
  );

const pullIds = (pulls: GithubPulls | undefined) => new Set((pulls?.authored ?? []).map(pullId));

export const pullsToSettle = (items: readonly Ticket[], open: GithubPulls | undefined) => {
  if (!open) return [];

  const ids = pullIds(open);

  return candidates(items).flatMap((item) => {
    const pull = chatPull(item);

    return pull === undefined || ids.has(pull) ? [] : [pull];
  });
};

export const archiveCandidates = (dashboard: Dashboard) => {
  const pinned = new Set(
    (dashboard.pins ?? []).flatMap((pin) => (pin.kind === 'item' ? [pin.key] : [])),
  );

  return candidates(conversationsOf(dashboard)).filter((item) => !pinned.has(item.key));
};

export const shippedReasons = (
  items: readonly Ticket[],
  {
    board,
    issues,
    merged,
  }: { board: JiraBoard; issues?: readonly JiraIssue[]; merged?: GithubPulls },
): ArchiveReason[] => {
  const keyed = new Map(issues?.map((issue) => [issue.key, issue]));
  const landed = pullIds(merged);

  return candidates(items).flatMap((item): ArchiveReason[] => {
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

type ShippedSources = {
  dashboard: () => Promise<Dashboard>;
  work: NeedsService['work'];
  merged: () => Promise<GithubPulls>;
  archive: (reasons: ArchiveReason[]) => Promise<unknown>;
};

const failed = (error: unknown) => {
  logger.warning('Finished chats could not be checked for archiving: {error}', { error });

  return undefined;
};

/** Archives conversations whose ticket or pull request shipped, with no app open. */
export const createShippedArchive = ({ dashboard, work, merged, archive }: ShippedSources) => {
  // Kept per set of pull requests that left the open list, so a new one is looked up at once.
  const settled = createPromiseCache<string, GithubPulls>({
    ttlMs: QUERY_TIMING.githubClosedPulls.fresh,
  });

  let timer: ReturnType<typeof setInterval> | undefined;

  const check = async () => {
    const board = await dashboard();

    const items = archiveCandidates(board).filter(
      (item) => jiraKeys(item).length > 0 || chatPull(item),
    );

    if (!items.length) return;

    const { prs, tickets, board: jiraBoard } = await work(board);
    const left = pullsToSettle(items, prs.value);

    const reasons = shippedReasons(items, {
      board: jiraBoard,
      issues: tickets.value,
      merged: left.length
        ? await settled.read(left.toSorted().join(' '), merged).catch(failed)
        : undefined,
    });

    if (reasons.length) await archive(reasons);
  };

  return {
    start: () => {
      timer = setInterval(() => check().catch(failed), QUERY_TIMING.githubPulls.every);
      timer.unref();
    },
    close: () => clearInterval(timer),
  };
};
