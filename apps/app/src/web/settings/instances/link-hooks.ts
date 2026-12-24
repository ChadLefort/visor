import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BACKEND_RESTART } from '@visor/shared/link/backend-restart';
import { LinkSyncSchema } from '@visor/shared/link/link';
import type { LinkSync, LinkView } from '@visor/shared/link/link';
import { LINK_SYNC } from '@visor/shared/link/link-words';
import { QUERY_TIMING } from '@visor/shared/streams/query-timing';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';
import { useState } from 'react';
import * as z from 'zod/mini';

import type { LinkApp } from '~/server/link/route';
import { useOptimisticChanges } from '~/web/shared/useOptimisticChanges';

import { SETTINGS_KEY } from '../data';
import { turnFailure } from '../setting-changes';
import { BACKENDS_KEY, LINK_KEY } from './link-keys';
import { restartLinkedBackends } from './restart-backends';

const link = hc<LinkApp>('/api').link;

export const linkOptions = queryOptions({
  queryKey: LINK_KEY,
  queryFn: ({ signal }) => call(link.$get(undefined, { init: { signal } })),
  staleTime: 60_000,
});

/**
 * Whether an address is this instance's or another member of its link. Visor opens nothing else,
 * whatever another instance names.
 */
export const useIsLinked = () => {
  const view = useQuery(linkOptions).data;

  return (url: string) =>
    Boolean(view?.linked && view.members.some((member) => member.url === url));
};

const membersOf = (view: LinkView) => (view.linked ? view.members : []);

export const useLinkMember = (url: string) =>
  useQuery({ ...linkOptions, select: membersOf }).data?.find((member) => member.url === url);

export const useLink = () =>
  useQuery({
    ...linkOptions,
    staleTime: QUERY_TIMING.standard.fresh,
    refetchInterval: 30_000,
  });

export const useLinkedBackends = (enabled: boolean) =>
  useQuery({
    queryKey: BACKENDS_KEY,
    queryFn: ({ signal }) => call(link.backends.$get(undefined, { init: { signal } })),
    enabled,
    refetchInterval: BACKEND_RESTART.statusEveryMs,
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

// The group decides the instance list, so Settings reads again after any change to it.
const useLinkChange = <Input, Output>(send: (input: Input) => Promise<Output>) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: send,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: LINK_KEY });
      void client.invalidateQueries({ queryKey: SETTINGS_KEY });
    },
  });
};

export const useInviteLink = () =>
  useLinkChange((json: { origin: string }) => call(link.invite.$post({ json })));

export const useJoinLink = () =>
  useLinkChange((json: { code: string; origin: string }) => call(link.join.$post({ json })));

export const useSetLinkMaster = () =>
  useLinkChange((json: { url: string }) => call(link.master.$post({ json })));

export const useRemoveLinkMember = () =>
  useLinkChange((json: { url: string }) => call(link.remove.$post({ json })));

const SyncChangeSchema = z.strictObject({ key: z.keyof(LinkSyncSchema), on: z.boolean() });

type SyncChange = z.infer<typeof SyncChangeSchema>;

const syncName = (key: keyof LinkSync) =>
  LINK_SYNC.switches.find((item) => item.key === key)?.what ?? key;

export const useLinkSync = (reported: LinkSync) => {
  const { pending, push } = useOptimisticChanges({
    mutationKey: ['link', 'sync'],
    schema: SyncChangeSchema,
    send: ({ key, on }: SyncChange) => call(link.sync.$post({ json: { [key]: on } })),
    // Only the group's own view: the backends' list lives under the same key, in another shape.
    confirm: async (client, _change, view: LinkView) => {
      await client.cancelQueries({ queryKey: LINK_KEY, exact: true });
      client.setQueryData(LINK_KEY, view);
    },
    failed: ({ key, on }) => turnFailure(on, syncName(key)),
    refresh: (client) => client.invalidateQueries({ queryKey: LINK_KEY, exact: true }),
  });

  const sync: LinkSync = { ...reported };

  for (const { key, on } of pending) sync[key] = on;

  return {
    sync,
    set: (key: keyof LinkSync, on: boolean) => push({ key, on }),
  };
};
