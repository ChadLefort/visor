import { partialMatchKey, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { GIT_ROUTES, GRAPH_MOVED_STATUS } from '@visor/shared/git/git';
import type { GitStatus } from '@visor/shared/git/git';
import { GIT_FRESH_MS } from '@visor/shared/git/status-poll';
import { SEARCH_WAIT } from '@visor/shared/search';
import { useEffect, useEffectEvent } from 'react';

import { gitPath } from '../backend/actions';
import { gitReadKey } from '../backend/query-keys';

type CommitsOptions = { chat: string; status?: GitStatus; focus?: string; query?: string };

export const useCommits = ({ chat, status, focus = '', query = '' }: CommitsOptions) => {
  const { chats } = useApp();
  const client = useQueryClient();
  const { path, answer } = GIT_ROUTES.graph;
  const queryKey = gitReadKey('history', chat, query, focus, status?.head);

  const commits = useInfiniteQuery({
    queryKey,
    queryFn: async ({ pageParam, signal }) => {
      if (query && !pageParam) {
        await Bun.sleep(SEARCH_WAIT);
        signal.throwIfAborted();
      }

      const filters = Object.entries({ focus, query, cursor: pageParam });

      return chats.get(
        gitPath(path, chat, {
          scope: 'branch',
          others: 'hide',
          ...Object.fromEntries(filters.filter(([, value]) => value)),
        }),
        answer,
        signal,
      );
    },
    initialPageParam: '',
    getNextPageParam: ({ cursor }) => cursor ?? undefined,
    enabled: status !== undefined,
    staleTime: GIT_FRESH_MS,
    retry: false,
    placeholderData: (previous, last) =>
      last && partialMatchKey(last.queryKey, gitReadKey('history', chat, query))
        ? previous
        : undefined,
  });

  const { data, error, isPending, hasNextPage, isFetchingNextPage, isPlaceholderData } = commits;
  const pages = data?.pages ?? [];
  const startOver = useEffectEvent(() => client.resetQueries({ queryKey }));

  useEffect(() => {
    if (data && error?.cause === GRAPH_MOVED_STATUS) void startOver();
  }, [data, error]);

  return {
    rows: pages.flatMap((page) => page.rows),
    search: pages[0]?.search,
    error,
    isPending,
    later: {
      more: hasNextPage && !isPlaceholderData,
      loading: isFetchingNextPage,
      error,
      show: () => void commits.fetchNextPage({ cancelRefetch: false }),
    },
  };
};
