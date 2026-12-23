import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { needsOwnerDecision } from '@visor/shared/chats/ticket';
import { InstanceOnlineSchema, InstanceStatusSchema } from '@visor/shared/link/instances';
import type { Instance } from '@visor/shared/link/instances';
import { isSafeNext, signInNext } from '@visor/shared/link/link';
import { settingsPage } from '@visor/shared/navigation/web-shell';
import { isLoopbackHost } from '@visor/shared/network';
import { QUERY_ROOTS } from '@visor/shared/streams/stream-notices';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';
import { useEffect } from 'react';
import * as z from 'zod/mini';
import { createStore, useStore } from 'zustand';

import type { LinkApp } from '~/server/link/route';
import { fallbackPolling } from '~/web/data/event-stream';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { useSettings } from '~/web/settings/useSettings';
import { desktopBridge, useDesktopInstances } from '~/web/shared/desktop-bridge';

import {
  activateWarmInstance,
  askFrameToSwitch,
  framable,
  framesInstance,
  hasWarmFrame,
  inInstanceFrame,
  resumeInstance,
  showInstance,
  useFramedInstance,
} from './frame';
import { rememberedInstancePage, rememberOfflineInstances } from './recovery';

const api = hc<LinkApp>('/api');

const INSTANCE_STATUS_KEY = ['instances', 'status'] as const;

type SwitchingState = {
  target: { url: string; name?: string } | null;
  host: { url: string; name?: string } | null;
  attempt: number;
};

const switchingStore = createStore<SwitchingState>()(() => ({
  target: null,
  host: null,
  attempt: 0,
}));

const currentSwitching = { ...switchingStore, getInitialState: switchingStore.getState };

export const setHostSwitching = (host: { url: string; name?: string } | null) =>
  switchingStore.setState({ host });

export const useSwitchingInstance = () => {
  const pending = useStore(currentSwitching, (state) => state.target ?? state.host);
  const framed = useFramedInstance();

  if (pending) return pending;

  if (framed?.state === 'loading' && !framed.cover) return { url: framed.url };

  return null;
};

// oxlint-disable-next-line visor/comments -- one server route serves two response shapes
// One route answers for every instance, or for the one a url names, so each read checks its shape.
const instanceStatus = async <T>(
  schema: z.core.$ZodType<T>,
  query: { url?: string; refresh?: 'true' },
  signal?: AbortSignal,
) => z.parse(schema, await call(api.instances.status.$get({ query }, { init: { signal } })));

export const useLinkedNow = () =>
  useQuery({
    queryKey: QUERY_ROOTS.linkedNow,
    queryFn: ({ signal }) => call(api.link.now.$get(undefined, { init: { signal } })),
    refetchInterval: () => fallbackPolling.refetchInterval({ queryKey: DASHBOARD_KEY }),
    staleTime: 10_000,
    retry: false,
  });

export const useLinkedNowErrors = () =>
  new Map(
    (useLinkedNow().data ?? []).flatMap(({ instance, error }) =>
      error ? [[instance.url, error] as const] : [],
    ),
  );

export type InstanceActivity = { working: number; needs: number };

export const useLinkedNowActivity = () =>
  new Map<string, InstanceActivity>(
    (useLinkedNow().data ?? []).flatMap(({ instance, items, error }) => {
      if (error) return [];

      let working = 0;
      let needs = 0;

      for (const item of items) {
        if (item.snoozedUntil) continue;

        if (item.status === 'running') working += 1;
        else if (needsOwnerDecision(item)) needs += 1;
      }

      return working || needs ? [[instance.url, { working, needs }] as const] : [];
    }),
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

export const useListedInstancesState = () => {
  const desktop = useDesktopInstances();
  const settings = useSettings(!desktop);
  const listed = desktop ?? settings.data?.settings.instances ?? [];

  const choices = listedChoices(listed, settings.data?.settings);
  const metadata = JSON.stringify(choices.map(({ name, url }) => ({ name, url })));
  const ready = Boolean(desktop || settings.data);

  useEffect(() => {
    if (ready) rememberOfflineInstances(OfflineInstancesSchema.parse(JSON.parse(metadata)));
  }, [metadata, ready]);

  return { listed: listed.length ? choices : [], ready };
};

export const useListedInstances = (): InstanceChoice[] => useListedInstancesState().listed;

export const useCachedInstances = () => {
  const desktop = useDesktopInstances();
  const settings = useSettings(false);

  const status = useQuery<Record<string, boolean>>({
    queryKey: INSTANCE_STATUS_KEY,
    queryFn: ({ signal }) => instanceStatus(InstanceStatusSchema, {}, signal),
    enabled: false,
  });

  const listed = desktop ?? settings.data?.settings.instances ?? [];
  const choices = listed.length ? listedChoices(listed, settings.data?.settings) : [];

  return { listed: choices, status: status.data };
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

const SignInAnswerSchema = z.object({ url: z.string(), from: z.string() });

// A linked instance opens signed in, at a one-time page this one asks it for. `elsewhere` is a
// page open at another address than the group knows its instance by, like a reverse proxy's set
// after linking: the others list only that address in their CSP, so they refuse this page's frame.
// It's unknown when the other didn't sign the owner in.
const resolveOpening = async (
  url: string,
  next?: string,
): Promise<{ ok: true; page: string; elsewhere?: boolean } | { ok: false }> => {
  const here = window.location.origin;
  const fallback = next ?? '/';

  if (url === here || isLoopbackHost(new URL(url).hostname)) {
    return { ok: true, page: fallback, elsewhere: false };
  }

  const safeNext = signInNext(next);

  try {
    const response = await api.link['sign-in'].$post({
      json: { url, ...(safeNext !== undefined ? { next: safeNext } : {}) },
    });

    if (response.ok) {
      const parsed = SignInAnswerSchema.safeParse(await response.json());

      if (parsed.success) {
        const signed = new URL(parsed.data.url);

        return {
          ok: true,
          page: signed.origin === url ? `${signed.pathname}${signed.search}` : fallback,
          elsewhere: parsed.data.from !== here,
        };
      }
    } else if (response.status === 502 || response.status === 503 || response.status === 504) {
      const body = await response.json().catch(() => undefined);
      const error = typeof body === 'object' && body && 'error' in body ? String(body.error) : '';

      if (!error.toLowerCase().includes('certificate')) return { ok: false };
    }
  } catch {
    // Fall back to the status probe when sign-in isn't available or the instance isn't linked.
  }

  if (!(await answers(url))) return { ok: false };

  return { ok: true, page: fallback };
};

const homeOf = <T>(instances: readonly T[]) => instances[0];

/** The window reaches this Mac on loopback while the others know it by its shared address, so it goes by its name. */
const desktopInstanceUrl = (
  instances: readonly Pick<Instance, 'name' | 'url'>[],
  url: string,
  name?: string,
) => {
  if (instances.some((instance) => instance.url === url)) return url;

  const home = homeOf(instances);

  return home && home.name === name ? home.url : undefined;
};

const sanitizeNext = (next?: string): string | undefined => {
  if (next === undefined) return undefined;

  return isSafeNext(next) ? next : (settingsPage(next) ?? '/');
};

export const cancelSwitch = () =>
  switchingStore.setState((state) => ({ target: null, attempt: state.attempt + 1 }));

const beginSwitch = (url: string, name?: string) => {
  const attempt = switchingStore.getState().attempt + 1;

  switchingStore.setState({ target: { url, name }, attempt });

  return attempt;
};

const endSwitch = (attempt: number) => {
  if (switchingStore.getState().attempt === attempt) {
    switchingStore.setState({ target: null });
  }
};

export const switchInstance = async (
  address: string,
  next?: string,
  name?: string,
  openHere = (page: string) => window.location.assign(page),
) => {
  const explicit = sanitizeNext(next);
  const desktop = desktopBridge();
  const listed = desktop?.instances;
  const url = listed ? desktopInstanceUrl(listed, address, name) : address;

  if (!url) {
    cancelSwitch();
    window.open(`${address}${explicit ?? '/'}`, '_blank', 'noopener');

    return true;
  }

  if (!desktop && inInstanceFrame()) {
    cancelSwitch();
    askFrameToSwitch(url, explicit ?? '/');

    return true;
  }

  if (!desktop && url === window.location.origin) {
    cancelSwitch();
    showInstance(null);

    if (explicit && explicit !== '/') openHere(explicit);

    return true;
  }

  if (!desktop && hasWarmFrame(url)) {
    cancelSwitch();
    activateWarmInstance(url, explicit);

    return true;
  }

  const targetPage =
    explicit ?? (!desktop && framable(url) ? (rememberedInstancePage(url) ?? '/') : undefined);

  const attempt = beginSwitch(url, name);

  try {
    const opened = await resolveOpening(url, targetPage);

    if (switchingStore.getState().attempt !== attempt) return true;

    if (!opened.ok) return false;

    if (desktop) {
      desktop.switchInstance(url, opened.page === '/' ? undefined : opened.page);
    } else if (framesInstance(url, opened.elsewhere)) {
      resumeInstance(url, opened.page, { cover: false });
    } else {
      window.location.assign(`${url}${opened.page}`);
    }

    return true;
  } finally {
    endSwitch(attempt);
  }
};

export const switchHome = (next: string) => {
  const home = homeOf(desktopBridge()?.instances ?? []);

  return home ? switchInstance(home.url, next) : Promise.resolve(false);
};
