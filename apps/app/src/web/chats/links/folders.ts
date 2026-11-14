import { queryOptions } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import {
  hasFields,
  isRecordOf,
  isStringList,
  latest,
  persistedStore,
} from '@visor/ui/state/persisted';
import { hc } from 'hono/client';

import type { FoldersApp } from '@/server/folders/route';

const folders = hc<FoldersApp>('/api').folders;

/** Folders under home matching what the owner typed, to pick one for a chat to work in. */
export const folderSuggestionsOptions = (query: string) =>
  queryOptions({
    queryKey: ['folders', 'suggestions', query],
    queryFn: ({ signal }) => call(folders.$get({ query: { q: query } }, { init: { signal } })),
    staleTime: 10_000,
  });

/** The real path of a folder the owner chose, or why a chat can't work there. */
export const checkFolder = (path: string) => call(folders.check.$get({ query: { path } }));

const RECENT = 5;

type RecentFolders = { paths: string[]; labels: Record<string, string> };

const isString = (value: unknown): value is string => typeof value === 'string';

/**
 * The folders outside projects this device's chats worked in last, newest first, each with its
 * label as the chooser shows it, from `~/` under home.
 */
export const recentFolders = persistedStore({
  key: 'visor:chats:recent-folders',
  defaults: { paths: [], labels: {} } as RecentFolders,
  accept: (value): value is RecentFolders =>
    hasFields<RecentFolders>(value, {
      paths: isStringList,
      labels: (labels) => isRecordOf(labels, isString),
    }),
});

export const rememberFolder = (path: string, label: string) => {
  const { paths, labels } = latest(recentFolders);
  const kept = [path, ...paths.filter((item) => item !== path)].slice(0, RECENT);

  recentFolders.setState({
    paths: kept,
    labels: Object.fromEntries(
      kept
        .map((item) => [item, item === path ? label : labels[item]])
        .filter((entry): entry is [string, string] => entry[1] !== undefined),
    ),
  });
};
