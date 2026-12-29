import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import type { JiraBoardOpened } from '@visor/shared/jira/jira-boards';
import type { JiraLoginUpdate } from '@visor/shared/jira/jira-login';
import { QUERY_TIMING } from '@visor/shared/streams/query-timing';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';
import { useEffect, useRef } from 'react';

import { TICKET_LINKS_KEY } from '~/web/data/query-keys';
import { SETTINGS_KEY, settingsOptions } from '~/web/settings/data';

import { pickBoard } from './board-choice';
import { boards, connection, JIRA_ASSIGNED_KEY } from './queries';

const JIRA_KEY = ['jira'] as const;

const BOARDS_KEY = ['jira', 'boards'] as const;

export const BOARD_CHANGE_KEY = ['jira', 'boards', 'change'] as const;

const CONNECTION_KEY = ['jira', 'connection'] as const;

const boardListOptions = queryOptions({
  queryKey: BOARDS_KEY,
  queryFn: ({ signal }) => call(boards.$get(undefined, { init: { signal } })),
  staleTime: QUERY_TIMING.lookups.fresh,
});

export const boardSearchOptions = (query: string) =>
  queryOptions({
    queryKey: [...BOARDS_KEY, 'search', query],
    queryFn: ({ signal }) =>
      call(boards.search.$get({ query: { q: query } }, { init: { signal } })),
    staleTime: QUERY_TIMING.lookups.fresh,
  });

const connectionOptions = queryOptions({
  queryKey: CONNECTION_KEY,
  queryFn: ({ signal }) => call(connection.$get(undefined, { init: { signal } })),
  staleTime: 60_000,
});

export const useJiraConnection = () => useQuery(connectionOptions);

export const useSaveJiraLogin = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (update: JiraLoginUpdate) => call(connection.$post({ json: update })),
    gcTime: 0,
    onSuccess: async (saved) => {
      client.setQueryData(connectionOptions.queryKey, saved);
      await Promise.all([
        client.resetQueries({
          queryKey: JIRA_KEY,
          predicate: ({ queryKey }) => queryKey[1] !== CONNECTION_KEY[1],
        }),
        client.resetQueries({ queryKey: JIRA_ASSIGNED_KEY }),
        client.resetQueries({ queryKey: TICKET_LINKS_KEY }),
        client.invalidateQueries({ queryKey: SETTINGS_KEY }),
      ]);
    },
  });
};

export const useBoardList = (enabled = true) => useQuery({ ...boardListOptions, enabled });

const rereadSettings = (client: QueryClient) => client.query({ ...settingsOptions, staleTime: 0 });

const useBoardChange = (
  send: (id: number) => Promise<JiraBoardOpened>,
  then?: (id: number) => void,
) => {
  const client = useQueryClient();

  return useMutation({
    mutationKey: BOARD_CHANGE_KEY,
    mutationFn: send,
    onSuccess: async (_opened, id) => {
      await rereadSettings(client);
      then?.(id);
    },
  });
};

const param = (id: number) => ({ param: { id: String(id) } });

export const useOpenBoard = () =>
  useBoardChange((id) => call(boards[':id'].open.$post(param(id))), pickBoard);

export const useRereadBoard = (id?: number) => {
  const { mutate } = useBoardChange((board) => call(boards[':id'].open.$post(param(board))));
  const read = useRef(false);

  useEffect(() => {
    if (id === undefined || read.current) return;

    read.current = true;
    mutate(id);
  }, [id, mutate]);
};

export const useDefaultBoard = () =>
  useBoardChange((id) => call(boards[':id'].default.$post(param(id))));

export const useRefreshBoards = () => {
  const client = useQueryClient();

  return useMutation({
    mutationKey: BOARD_CHANGE_KEY,
    mutationFn: () => call(boards.refresh.$post()),
    onError: (error) => toast.error("Couldn't refresh the boards", { error }),
    onSuccess: async (listed) => {
      client.setQueryData(BOARDS_KEY, listed);
      await rereadSettings(client);
    },
  });
};
