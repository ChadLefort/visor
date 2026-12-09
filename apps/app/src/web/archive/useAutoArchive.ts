import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AUTO_ARCHIVE_MAX } from '@visor/shared/chats/archive';
import type { Ticket } from '@visor/shared/chats/ticket';
import { viewById } from '@visor/shared/navigation/views';
import { call } from '@visor/ui/api';
import { useEffect, useRef } from 'react';

import { useDashboardPart } from '~/web/data/dashboard';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { pullHistoryOptions, pullsOptions } from '~/web/github/queries';
import { boardIssuesOptions } from '~/web/jira/queries';
import { useDefaultJiraBoard } from '~/web/jira/useJiraBoard';
import { useViews } from '~/web/views/useViews';

import { archiveApi } from './archive';
import { archiveCandidates, autoArchiveReasons, pullsToSettle } from './auto-archive';
import type { Reason } from './auto-archive';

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
