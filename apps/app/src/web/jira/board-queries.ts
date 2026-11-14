import {
  type QueryClient,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { JiraBoardOpened } from '@visor/shared/jira-boards';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toast';
import { useEffect, useRef } from 'react';

import { settingsOptions } from '@/web/settings/data';

import { pickBoard } from './board-choice';
import { boards, connection } from './queries';

const BOARDS_KEY = ['jira', 'boards'] as const;

/** Every change that saves boards into settings, so a page can wait while one runs. */
export const BOARD_CHANGE_KEY = ['jira', 'boards', 'change'] as const;

const boardListOptions = queryOptions({
  queryKey: BOARDS_KEY,
  queryFn: ({ signal }) => call(boards.$get(undefined, { init: { signal } })),
  staleTime: 5 * 60_000,
});

/** Boards Jira finds by name or project key, for a site with more boards than one read lists. */
export const boardSearchOptions = (query: string) =>
  queryOptions({
    queryKey: [...BOARDS_KEY, 'search', query],
    queryFn: ({ signal }) =>
      call(boards.search.$get({ query: { q: query } }, { init: { signal } })),
    staleTime: 5 * 60_000,
  });

const connectionOptions = queryOptions({
  queryKey: ['jira', 'connection'],
  queryFn: ({ signal }) => call(connection.$get(undefined, { init: { signal } })),
  staleTime: 60_000,
});

export const useJiraConnection = () => useQuery(connectionOptions);

export const useBoardList = (enabled = true) => useQuery({ ...boardListOptions, enabled });

// Read even where nothing watches settings, since the board picker only reads what's cached.
const rereadSettings = (client: QueryClient) =>
  client.fetchQuery({ ...settingsOptions, staleTime: 0 });

// Opening or defaulting a board saves its columns and mapping in settings.
const useBoardChange = (
  send: (id: number) => Promise<JiraBoardOpened>,
  then?: (id: number) => void,
) => {
  const client = useQueryClient();

  return useMutation({
    mutationKey: BOARD_CHANGE_KEY,
    retry: false,
    mutationFn: send,
    onSuccess: async (_opened, id) => {
      await rereadSettings(client);
      then?.(id);
    },
  });
};

const param = (id: number) => ({ param: { id: String(id) } });

/** Reads the board from Jira again, saves it, and follows it on this device. */
export const useOpenBoard = () =>
  useBoardChange((id) => call(boards[':id'].open.$post(param(id))), pickBoard);

/**
 * Reads the board's columns from Jira again when the view opens, keeping its mapping. Only the board
 * it opened with: one picked later was just read by the pick.
 */
export const useRereadBoard = (id?: number) => {
  const { mutate } = useBoardChange((board) => call(boards[':id'].open.$post(param(board))));
  const read = useRef(false);

  useEffect(() => {
    if (id === undefined || read.current) return;

    read.current = true;
    mutate(id);
  }, [id, mutate]);
};

/** Makes a board the default, which devices without a pick of their own open. */
export const useDefaultBoard = () =>
  useBoardChange((id) => call(boards[':id'].default.$post(param(id))));

/** Reads the board list and every saved board's columns from Jira again. */
export const useRefreshBoards = () => {
  const client = useQueryClient();

  return useMutation({
    mutationKey: BOARD_CHANGE_KEY,
    retry: false,
    mutationFn: () => call(boards.refresh.$post()),
    onError: (error) => toast.error("Couldn't refresh the boards", { error }),
    onSuccess: async (listed) => {
      client.setQueryData(BOARDS_KEY, listed);
      await rereadSettings(client);
    },
  });
};
