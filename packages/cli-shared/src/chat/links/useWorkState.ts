import { useQueries, useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { currentTheme, useThemeStore } from '@visor/cli-shared/theme/appearance';
import { apiPath } from '@visor/shared/api/api-paths';
import { STAGE_COLORS } from '@visor/shared/appearance/stage-colors';
import type { Ticket } from '@visor/shared/chats/ticket';
import { ticketPath } from '@visor/shared/chats/ticket-path';
import { ExternalLinkSchema } from '@visor/shared/ci/external-links';
import { GithubPullDetailSchema, parsePullPrefix } from '@visor/shared/github/github';
import type { WorkStage } from '@visor/shared/github/work-stage';
import { JiraIssueDetailSchema } from '@visor/shared/jira/jira-panel';
import * as z from 'zod/mini';

import type { ChatBackend } from '../backend/client';
import { answerKey } from '../backend/query-keys';
import { answerQuery } from '../backend/useRead';

const LinksSchema = z.object({ jira: ExternalLinkSchema, github: ExternalLinkSchema });

export type ExternalLinks = z.infer<typeof LinksSchema>;

const STALE = 60_000;

export const useStageColor = () => {
  const { palette } = currentTheme(useThemeStore((state) => state.appearance));

  return (stage: WorkStage) => palette[STAGE_COLORS[stage]];
};

export const useExternalLinks = (ticket: Ticket, wanted: boolean) => {
  const path = `${ticketPath(ticket.key)}/links`;

  return useQuery({
    ...answerQuery(useApp().chats, { path, schema: LinksSchema }),
    queryKey: [...answerKey(path), ticket.linkedTicket?.key ?? '', ticket.pullRequest?.url ?? ''],
    enabled: wanted,
    staleTime: STALE,
  }).data;
};

const issueOptions = (chats: ChatBackend, key: string) => ({
  ...answerQuery(chats, { path: apiPath('jiraIssue', { key }), schema: JiraIssueDetailSchema }),
  staleTime: STALE,
});

export const useIssue = (key: string) => useQuery(issueOptions(useApp().chats, key));

export const useIssues = (keys: readonly string[]) => {
  const { chats } = useApp();

  return useQueries({ queries: keys.map((key) => issueOptions(chats, key)) }).map(
    ({ data }) => data,
  );
};

export const usePulls = (urls: readonly string[]) => {
  const { chats } = useApp();

  return useQueries({
    queries: urls.map((url) => {
      const { owner = '', repo = '', number = '' } = parsePullPrefix(url) ?? {};

      return {
        ...answerQuery(chats, {
          path: apiPath('pull', { owner, name: repo, number }),
          schema: GithubPullDetailSchema,
        }),
        enabled: number !== '',
        staleTime: STALE,
        refetchInterval: STALE,
      };
    }),
  }).map(({ data }) => data);
};
