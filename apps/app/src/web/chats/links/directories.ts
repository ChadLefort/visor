import { queryOptions } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { latest, persistedStore } from '@visor/ui/state/persisted';
import { hc } from 'hono/client';
import * as z from 'zod/mini';

import type { DirectoriesApp } from '~/server/directories/route';

import { RECENT_FOLDERS_KEY } from './recent-folders-key';

const directories = hc<DirectoriesApp>('/api').folders;

const suggestionsKey = (query: string) => ['folders', 'suggestions', query] as const;

export const directorySuggestionsOptions = (query: string) =>
  queryOptions({
    queryKey: suggestionsKey(query),
    queryFn: ({ signal }) => call(directories.$get({ query: { q: query } }, { init: { signal } })),
    staleTime: 10_000,
  });

export const checkDirectory = (path: string) => call(directories.check.$get({ query: { path } }));

const RECENT = 5;

const RecentDirectoriesSchema = z.object({
  paths: z.array(z.string()),
  labels: z.record(z.string(), z.string()),
});

export const recentDirectories = persistedStore<z.infer<typeof RecentDirectoriesSchema>>({
  key: RECENT_FOLDERS_KEY,
  defaults: { paths: [], labels: {} },
  schema: z.partial(RecentDirectoriesSchema),
});

export const rememberDirectory = (path: string, label: string) => {
  const { paths, labels } = latest(recentDirectories);
  const kept = [path, ...paths.filter((item) => item !== path)].slice(0, RECENT);

  recentDirectories.setState({
    paths: kept,
    labels: Object.fromEntries(
      kept
        .map((item) => [item, item === path ? label : labels[item]])
        .filter((entry): entry is [string, string] => entry[1] !== undefined),
    ),
  });
};
