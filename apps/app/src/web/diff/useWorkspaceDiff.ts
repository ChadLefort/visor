import { useQuery } from '@tanstack/react-query';
import type { DiffScope } from '@visor/shared/git/diff-scopes';
import { call } from '@visor/ui/api';

import { conversation, keyed } from '~/web/data/conversations';

import { parsePatch } from './parse-patch';

export const workspaceDiffKey = (ticketKey: string) => ['diff', ticketKey] as const;

export const useWorkspaceDiff = (ticketKey: string, scope: DiffScope) =>
  useQuery({
    queryKey: [...workspaceDiffKey(ticketKey), scope],
    queryFn: async ({ signal }) => {
      const snapshot = await call(
        conversation.diff.$get({ ...keyed(ticketKey), query: { scope } }, { init: { signal } }),
      );

      const files = snapshot.available ? parsePatch(snapshot.patch) : [];

      return { snapshot, files };
    },
    gcTime: 60_000,
    staleTime: 15_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
