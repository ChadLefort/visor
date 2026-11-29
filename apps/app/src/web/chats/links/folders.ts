import { queryOptions } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { latest, persistedStore } from '@visor/ui/state/persisted';
import { hc } from 'hono/client';
import * as z from 'zod/mini';

import type { FoldersApp } from '~/server/folders/route';

const folders = hc<FoldersApp>('/api').folders;

export const folderSuggestionsOptions = (query: string) =>
  queryOptions({
    queryKey: ['folders', 'suggestions', query],
    queryFn: ({ signal }) => call(folders.$get({ query: { q: query } }, { init: { signal } })),
    staleTime: 10_000,
  });

export const checkFolder = (path: string) => call(folders.check.$get({ query: { path } }));

const RECENT = 5;

const RecentFoldersSchema = z.object({
  paths: z.array(z.string()),
  labels: z.record(z.string(), z.string()),
});

export const recentFolders = persistedStore<z.infer<typeof RecentFoldersSchema>>({
  key: 'visor:chats:recent-folders',
  defaults: { paths: [], labels: {} },
  schema: z.partial(RecentFoldersSchema),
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
