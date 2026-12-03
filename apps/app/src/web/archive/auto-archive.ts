import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AUTO_ARCHIVE_MAX, isArchived } from '@visor/shared/chats/archive';
import { chatTickets } from '@visor/shared/chats/chats';
import { PULL_REQUEST_URL, pullId } from '@visor/shared/github/github';
import type { GithubPulls } from '@visor/shared/github/github';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { boardStage, JIRA_END_STAGES } from '@visor/shared/jira/jira-panel';
import type { JiraBoard, JiraIssue, JiraStage } from '@visor/shared/jira/jira-panel';
import { viewById } from '@visor/shared/navigation/views';
import { isChat, waitsOnOwner } from '@visor/shared/types';
import type { Ticket } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import { useEffect, useRef } from 'react';

import { useDashboardPart } from '~/web/data/dashboard';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { pullHistoryOptions, pullsOptions } from '~/web/github/queries';
import { boardIssuesOptions } from '~/web/jira/queries';
import { useDefaultJiraBoard } from '~/web/jira/useJiraBoard';
import { pinnedKeys } from '~/web/pins/hooks';
import { useViews } from '~/web/views/useViews';

import { archiveApi } from './archive';

type Reason = { key: string; reason: string };

const SHIPPED = new Set<JiraStage | undefined>(JIRA_END_STAGES);

const shipped = (board: JiraBoard, issue: JiraIssue) =>
  SHIPPED.has(boardStage(board, issue)) || issue.statusCategory === 'done';

const jiraKeys = (item: Ticket) =>
  item.source === 'jira' && !item.linkedTicket
    ? [item.key]
    : chatTickets(item).map(({ key }) => key);

const chatPull = (item: Ticket) => {
  if (!isChat(item) || jiraKeys(item).length || !item.pullRequest) return undefined;

  const [, owner, name, number] = PULL_REQUEST_URL.exec(item.pullRequest.url) ?? [];

  return owner && name && number ? `${owner}/${name}#${number}` : undefined;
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

const reasonId = ({ key, reason }: Reason) => `${key} ${reason}`;

const NO_ITEMS: Ticket[] = [];

export const useAutoArchive = () => {
  const client = useQueryClient();
  const views = useViews();
  const gh = views.shown(viewById('github'));
  const jira = views.shown(viewById('jira'));
  const items = useDashboardPart(archiveCandidates).data ?? NO_ITEMS;
  // Only the data, so a fresh query result with the same data leaves the reasons as they were.
  const pulls = useQuery({ ...pullsOptions, enabled: gh }).data;
  // The default board's, as Needs you reads, so every device archives the same.
  const issues = useQuery({ ...boardIssuesOptions(), enabled: jira }).data;
  const board = useDefaultJiraBoard();

  const merged = useQuery({
    ...pullHistoryOptions('merged'),
    enabled: gh && pullsToSettle(items, pulls),
  }).data;

  const reasons = autoArchiveReasons(items, { board, issues, merged });
  // Each reason goes once a session, sent or not; the server keeps each from archiving twice.
  const sent = useRef(new Set<string>());

  const { mutate } = useMutation({
    mutationFn: (fresh: Reason[]) =>
      call(archiveApi['auto-archive'].$post({ json: { items: fresh } })),
    onSuccess: ({ archived }) => {
      if (archived.length) void refreshDashboard(client);
    },
  });

  useEffect(() => {
    const fresh = reasons
      .filter((reason) => !sent.current.has(reasonId(reason)))
      .slice(0, AUTO_ARCHIVE_MAX);

    if (!fresh.length) return;

    for (const reason of fresh) sent.current.add(reasonId(reason));

    mutate(fresh);
  }, [reasons, mutate]);
};
