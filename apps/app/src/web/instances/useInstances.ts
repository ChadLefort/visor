import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { InstanceOnlineSchema, InstanceStatusSchema } from '@visor/shared/link/instances';
import type { Instance } from '@visor/shared/link/instances';
import { isSafeNext } from '@visor/shared/link/link';
import { settingsPage } from '@visor/shared/navigation/web-shell';
import { isLoopbackHost } from '@visor/shared/network';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';
import { useEffect } from 'react';
import * as z from 'zod/mini';

import type { LinkApp } from '~/server/link/route';
import { useSettings } from '~/web/settings/useSettings';
import { desktopBridge, useDesktopInstances } from '~/web/shared/desktop-bridge';

import {
  askFrameToSwitch,
  framesInstance,
  inInstanceFrame,
  resumeInstance,
  showInstance,
} from './frame';
import { rememberOfflineInstances } from './recovery';

const api = hc<LinkApp>('/api');

const LINKED_NOW_KEY = ['instances', 'now'] as const;
const INSTANCE_STATUS_KEY = ['instances', 'status'] as const;

// oxlint-disable-next-line visor/comments -- one server route serves two response shapes
// One route answers for every instance, or for the one a url names, so each read checks its shape.
const instanceStatus = async <T>(
  schema: z.core.$ZodType<T>,
  query: { url?: string; refresh?: 'true' },
  signal?: AbortSignal,
) => z.parse(schema, await call(api.instances.status.$get({ query }, { init: { signal } })));

export const useLinkedNow = () =>
  useQuery({
    queryKey: LINKED_NOW_KEY,
    queryFn: ({ signal }) => call(api.link.now.$get(undefined, { init: { signal } })),
    refetchInterval: 15_000,
    staleTime: 10_000,
    retry: false,
  });

export const useLinkedNowErrors = () =>
  new Map(
    (useLinkedNow().data ?? []).flatMap(({ instance, error }) =>
      error ? [[instance.url, error] as const] : [],
    ),
  );

const OfflineInstancesSchema = z.array(z.object({ name: z.string(), url: z.string() }));

export type InstanceChoice = Instance & { current: boolean; local: boolean };

const choice = (instance: Instance, here: string) => ({
  ...instance,
  current: instance.url === here,
  local: isLoopbackHost(new URL(instance.url).hostname),
});

// The server checks the others, since this page may only reach its own.
const useOnline = (enabled: boolean) =>
  useQuery({
    queryKey: INSTANCE_STATUS_KEY,
    queryFn: ({ signal }) => instanceStatus(InstanceStatusSchema, {}, signal),
    enabled,
    refetchInterval: 30_000,
  });

const listedChoices = (
  listed: readonly Instance[],
  own:
    { instanceName?: string; instanceColor?: string; instanceIcon?: Instance['icon'] } | undefined,
): InstanceChoice[] => {
  if (typeof window === 'undefined') return [];

  const here = window.location.origin;
  const choices = listed.map((instance) => choice(instance, here));

  if (choices.some((item) => item.current)) return choices;

  const name = own?.instanceName ?? new URL(here).hostname.split('.')[0] ?? here;
  const color = own?.instanceColor;
  const icon = own?.instanceIcon;

  return [
    choice({ name, url: here, ...(color ? { color } : {}), ...(icon ? { icon } : {}) }, here),
    ...choices,
  ];
};

export const useListedInstances = (): InstanceChoice[] => {
  const desktop = useDesktopInstances();
  const settings = useSettings(!desktop);
  const listed = desktop ?? settings.data?.settings.instances ?? [];

  const choices = listedChoices(listed, settings.data?.settings);
  const metadata = JSON.stringify(choices.map(({ name, url }) => ({ name, url })));
  const ready = Boolean(desktop || settings.data);

  useEffect(() => {
    if (ready) rememberOfflineInstances(OfflineInstancesSchema.parse(JSON.parse(metadata)));
  }, [metadata, ready]);

  return listed.length ? choices : [];
};

export const useInstanceAvailability = () => {
  const listed = useListedInstances();
  const client = useQueryClient();

  const retry = useMutation({
    mutationFn: () => instanceStatus(InstanceStatusSchema, { refresh: 'true' }),
    onSuccess: (status) => client.setQueryData(INSTANCE_STATUS_KEY, status),
  });

  const status = useOnline(listed.length > 1);

  const instances = listed.filter(
    (item) =>
      item.current ||
      item.local ||
      (!status.isError && !retry.isError && status.data?.[item.url] === true),
  );

  const unavailable = listed.filter(
    (item) =>
      !item.current &&
      !item.local &&
      (status.isError || retry.isError || status.data?.[item.url] === false),
  );

  return {
    listed,
    instances,
    unavailable,
    checking: status.isFetching || retry.isPending,
    retry: retry.mutate,
    error: retry.error,
  };
};

// Re-check before switching in case it went down; the host frame checks for framed pages.
const answers = async (url: string) => {
  if (url === window.location.origin || isLoopbackHost(new URL(url).hostname)) return true;

  if (inInstanceFrame()) return true;

  try {
    return (await instanceStatus(InstanceOnlineSchema, { url })).online;
  } catch {
    return false;
  }
};

// A linked instance opens signed in, at a one-time page this one asks it for. `elsewhere` is a
// page open at another address than the group knows its instance by, like a reverse proxy's set
// after linking: the others list only that address in their CSP, so they refuse this page's frame.
// It's unknown when the other didn't sign the owner in.
const opening = async (
  url: string,
  next: string,
): Promise<{ page: string; elsewhere?: boolean }> => {
  const here = window.location.origin;

  if (url === here || isLoopbackHost(new URL(url).hostname)) {
    return { page: next, elsewhere: false };
  }

  try {
    const { url: page, from } = await call(api.link['sign-in'].$post({ json: { url, next } }));
    const signed = new URL(page);

    return {
      page: signed.origin === url ? `${signed.pathname}${signed.search}` : next,
      elsewhere: from !== here,
    };
  } catch {
    return { page: next };
  }
};

const homeOf = <T>(instances: readonly T[]) => instances[0];

/** The window reaches this Mac on loopback while the others know it by its shared address, so it goes by its name. */
export const desktopInstanceUrl = (
  instances: readonly Pick<Instance, 'name' | 'url'>[],
  url: string,
  name?: string,
) => {
  if (instances.some((instance) => instance.url === url)) return url;

  const home = homeOf(instances);

  return home && home.name === name ? home.url : undefined;
};

export const switchInstance = async (
  address: string,
  next = '/',
  name?: string,
  openHere = (page: string) => window.location.assign(page),
) => {
  if (!isSafeNext(next)) next = settingsPage(next) ?? '/';

  const listed = desktopBridge()?.instances;
  const url = listed ? desktopInstanceUrl(listed, address, name) : address;

  if (!url) {
    window.open(`${address}${next}`, '_blank', 'noopener');

    return true;
  }

  if (!(await answers(url))) return false;

  if (!desktopBridge() && inInstanceFrame()) {
    askFrameToSwitch(url, next);

    return true;
  }

  const { page, elsewhere } = await opening(url, next);
  const desktop = desktopBridge();

  if (desktop) desktop.switchInstance(url, page === '/' ? undefined : page);
  else if (framesInstance(url, elsewhere)) {
    if (url === window.location.origin) {
      showInstance(null);

      if (page !== '/') openHere(page);
    } else resumeInstance(url, page);
  } else window.location.assign(`${url}${page}`);

  return true;
};

export const switchHome = (next: string) => {
  const home = homeOf(desktopBridge()?.instances ?? []);

  return home ? switchInstance(home.url, next) : Promise.resolve(false);
};
