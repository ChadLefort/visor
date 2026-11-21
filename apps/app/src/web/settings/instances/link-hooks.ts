import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LinkedBackendsSchema,
  type LinkSync,
  type LinkView,
  LinkViewSchema,
} from '@visor/shared/link';
import { post, request } from '@visor/ui/api';
import { useState } from 'react';
import * as z from 'zod/mini';

import { useOptimisticChanges } from '@/web/shared/useOptimisticChanges';

import { SETTINGS_KEY } from '../data';
import { turnFailure } from '../setting-changes';
import { LINK_KEY } from './link-keys';
import { restartLinkedBackends } from './restart-backends';

export const linkOptions = queryOptions({
  queryKey: LINK_KEY,
  queryFn: ({ signal }) => request('/api/link', LinkViewSchema, { signal }),
});

/**
 * Whether an address is this instance's or another member of its link. Visor opens nothing else,
 * whatever another instance names.
 */
export const useIsLinked = () => {
  const view = useQuery({ ...linkOptions, staleTime: 60_000 }).data;

  return (url: string) =>
    Boolean(view?.linked && view.members.some((member) => member.url === url));
};

const membersOf = (view: LinkView) => (view.linked ? view.members : []);

/** A linked instance as Settings shows it, this one included, for its badge, by its address. */
export const useLinkMember = (url: string) =>
  useQuery({ ...linkOptions, staleTime: 60_000, select: membersOf }).data?.find(
    (member) => member.url === url,
  );

export const useLink = () => useQuery({ ...linkOptions, refetchInterval: 30_000 });

const BACKENDS_KEY = ['link', 'backends'] as const;

export const useLinkedBackends = (enabled: boolean) =>
  useQuery({
    queryKey: BACKENDS_KEY,
    queryFn: ({ signal }) => request('/api/link/backends', LinkedBackendsSchema, { signal }),
    enabled,
    refetchInterval: 15_000,
    retry: false,
  });

export const useRestartLinkedBackends = (self: string) => {
  const client = useQueryClient();
  const [progress, setProgress] = useState<Record<string, string>>({});

  const restart = useMutation({
    retry: false,
    mutationFn: (urls: string[]) =>
      restartLinkedBackends(client, urls, self, (url, message) =>
        setProgress((previous) => ({ ...previous, [url]: message })),
      ),
    onSettled: () => client.invalidateQueries({ queryKey: BACKENDS_KEY }),
  });

  return { ...restart, progress };
};

const CodeSchema = z.object({ code: z.string() });

// The group decides the instance list, so Settings reads again after any change to it.
const useLinkChange = <T>(path: string, schema: z.core.$ZodType<T>) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (input: Record<string, string>) => post(path, schema, input),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: LINK_KEY });
      void client.invalidateQueries({ queryKey: SETTINGS_KEY });
    },
  });
};

/** A one-time code for another instance to join this one's group, which starts here if none. */
export const useInviteLink = () => useLinkChange('/api/link/invite', CodeSchema);

export const useJoinLink = () => useLinkChange('/api/link/join', LinkViewSchema);

export const useSetLinkMaster = () => useLinkChange('/api/link/master', LinkViewSchema);

export const useRemoveLinkMember = () => useLinkChange('/api/link/remove', LinkViewSchema);

const SyncChangeSchema = z.strictObject({ key: z.enum(['todos', 'calendar']), on: z.boolean() });

type SyncChange = z.infer<typeof SyncChangeSchema>;

const SYNC_NAMES: Record<SyncChange['key'], string> = {
  todos: 'todo sync',
  calendar: 'calendar sync',
};

/**
 * The group's todo and calendar sync as they show, with a switch flipped a moment ago laid over
 * what the group last said, and `set` to flip one, which flips back with a toast if refused.
 */
export const useLinkSync = (reported: LinkSync) => {
  const { pending, push } = useOptimisticChanges({
    mutationKey: ['link', 'sync'],
    schema: SyncChangeSchema,
    send: ({ key, on }: SyncChange) => post('/api/link/sync', LinkViewSchema, { [key]: on }),
    // Only the group's own view: the backends' list lives under the same key, in another shape.
    confirm: async (client, _change, view: LinkView) => {
      await client.cancelQueries({ queryKey: LINK_KEY, exact: true });
      client.setQueryData(LINK_KEY, view);
    },
    failed: ({ key, on }) => turnFailure(on, SYNC_NAMES[key]),
    refresh: (client) => client.invalidateQueries({ queryKey: LINK_KEY, exact: true }),
  });

  return {
    sync: pending.reduce((sync, { key, on }) => ({ ...sync, [key]: on }), reported),
    set: (key: SyncChange['key'], on: boolean) => push({ key, on }),
  };
};
