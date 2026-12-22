import { queryOptions, useQueries, useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { currentTheme, useThemeStore } from '@visor/cli-shared/theme/appearance';
import { STAGE_COLORS } from '@visor/shared/appearance/stage-colors';
import { ExternalLinkSchema } from '@visor/shared/ci/external-links';
import { GithubPullDetailSchema } from '@visor/shared/github/github';
import type { WorkStage } from '@visor/shared/github/work-stage';
import { JiraIssueDetailSchema } from '@visor/shared/jira/jira-panel';
import * as z from 'zod/mini';

import { conversationPath } from '../backend/actions';
import type { ChatBackend } from '../backend/client';
import { useRead } from '../backend/useRead';
import { pullOf } from './pages';

const LinksSchema = z.object({ jira: ExternalLinkSchema, github: ExternalLinkSchema });

export type ExternalLinks = z.infer<typeof LinksSchema>;

const STALE = 60_000;

export const useStageColor = () => {
  const { palette } = currentTheme(useThemeStore((state) => state.appearance));

  return (stage: WorkStage) => palette[STAGE_COLORS[stage]];
};

export const useExternalLinks = (key: string, wanted: boolean) =>
  useRead({
    name: 'external-links',
    path: `${conversationPath(key)}/links`,
    schema: LinksSchema,
    wanted,
  });

const issueOptions = (chats: ChatBackend, key: string) =>
  queryOptions({
    queryKey: ['chat', 'issue', key],
    queryFn: ({ signal }) =>
      chats.get(`/api/jira/issues/${encodeURIComponent(key)}`, JiraIssueDetailSchema, signal),
    staleTime: STALE,
    retry: false,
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
      const pull = pullOf(url);

      return {
        queryKey: ['chat', 'pull', url],
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          chats.get(
            `/api/github/pulls/${pull?.repository}/${pull?.number}`,
            GithubPullDetailSchema,
            signal,
          ),
        enabled: Boolean(pull),
        staleTime: STALE,
        refetchInterval: STALE,
        retry: false,
      };
    }),
  }).map(({ data }) => data);
};
