import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type Instance, InstanceOnlineSchema, InstanceStatusSchema } from '@visor/shared/instances';
import { isSafeNext, LinkedNowSchema, LinkSignInSchema } from '@visor/shared/link';
import { isLoopbackHost } from '@visor/shared/network';
import { settingsPage } from '@visor/shared/web-shell';
import { post, request } from '@visor/ui/api';
import { useEffect } from 'react';

import { useSettings } from '@/web/settings/useSettings';
import { desktopBridge } from '@/web/shared/desktop-bridge';

import {
  askFrameToSwitch,
  inInstanceFrame,
  installedApp,
  resumeInstance,
  showInstance,
} from './frame';
import { rememberOfflineInstances } from './recovery';

/** What each linked instance has on, asked through this one's server. */
export const useLinkedNow = () =>
  useQuery({
    queryKey: ['instances', 'now'],
    queryFn: ({ signal }) => request('/api/link/now', LinkedNowSchema, { signal }),
    refetchInterval: 15_000,
    staleTime: 10_000,
    retry: false,
  });

/** Why each linked instance that couldn't say what it has on didn't, by its address. */
export const useLinkedNowErrors = () =>
  new Map(
    (useLinkedNow().data ?? []).flatMap(({ instance, error }) =>
      error ? [[instance.url, error] as const] : [],
    ),
  );

export type InstanceChoice = Instance & { current: boolean; local: boolean };

// Only a loopback address proves the instance runs on this computer, like the desktop app's own.
const choice = (instance: Instance, here: string) => ({
  ...instance,
  current: instance.url === here,
  local: isLoopbackHost(new URL(instance.url).hostname),
});

// The server checks the others, since this page may only reach its own.
const useOnline = (enabled: boolean) =>
  useQuery({
    queryKey: ['instances', 'status'],
    queryFn: ({ signal }) => request('/api/instances/status', InstanceStatusSchema, { signal }),
    enabled,
    refetchInterval: 30_000,
  });

/**
 * Every instance the owner listed. The desktop app knows every instance, this Mac included; a
 * browser only has its server's list, which leaves that server out, so it's added by the name
 * Settings gives it or its host name. Reopening the last one and opening a notice use this whole
 * list, so they never wait on a check.
 */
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
  const desktop = desktopBridge()?.instances;
  const settings = useSettings(!desktop);
  const listed = desktop ?? settings.data?.settings.instances ?? [];

  const choices = listedChoices(listed, settings.data?.settings);
  const metadata = JSON.stringify(choices.map(({ name, url }) => ({ name, url })));
  const ready = Boolean(desktop || settings.data);

  useEffect(() => {
    if (ready) rememberOfflineInstances(JSON.parse(metadata));
  }, [metadata, ready]);

  return listed.length ? choices : [];
};

/**
 * Where the sidebar can switch to. Opening one that doesn't answer leaves the window on a page that
 * never loads, so only this computer's, the current one and those that answered can be selected.
 */
export const useInstanceAvailability = () => {
  const listed = useListedInstances();
  const client = useQueryClient();

  const retry = useMutation({
    mutationFn: () => request('/api/instances/status?refresh=true', InstanceStatusSchema),
    onSuccess: (status) => client.setQueryData(['instances', 'status'], status),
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

// Asked again right before leaving, so one that went down since the last check isn't opened. This
// computer's own and the current one need no asking, and a framed page leaves it to the app around
// it, so going back home is never held up.
const answers = async (url: string) => {
  if (url === window.location.origin || isLoopbackHost(new URL(url).hostname)) return true;

  if (inInstanceFrame()) return true;

  try {
    return (
      await request(`/api/instances/status?url=${encodeURIComponent(url)}`, InstanceOnlineSchema)
    ).online;
  } catch {
    return false;
  }
};

// A linked instance opens signed in, at a one-time page this one asks it for, which then goes on to
// `next`. Any other, this computer's own and one that won't sign in open at `next` directly, which
// asks for the password if it needs to.
const openingPage = async (url: string, next: string) => {
  if (url === window.location.origin || isLoopbackHost(new URL(url).hostname)) return next;

  try {
    const signed = new URL((await post('/api/link/sign-in', LinkSignInSchema, { url, next })).url);

    return signed.origin === url ? `${signed.pathname}${signed.search}` : next;
  } catch {
    return next;
  }
};

// The desktop window lists this computer's own instance first.
const homeOf = <T>(instances: readonly T[]) => instances[0];

/**
 * Which of the desktop window's instances a linked one is. The others know this Mac by the address
 * it shares, but the window reaches it on loopback, so it goes by the name it gave them.
 */
export const desktopInstanceUrl = (
  instances: readonly Pick<Instance, 'name' | 'url'>[],
  url: string,
  name?: string,
) => {
  if (instances.some((instance) => instance.url === url)) return url;

  const home = homeOf(instances);

  return home && home.name === name ? home.url : undefined;
};

/**
 * Moves the window to another instance, at `next` there, or says false when it doesn't answer. A
 * linked instance's `name` lets the desktop app recognize itself. Back to this instance from a
 * frame, `openHere` opens `next`, which loads the app again unless the caller can route in place.
 */
export const switchInstance = async (
  address: string,
  next = '/',
  name?: string,
  openHere = (page: string) => window.location.assign(page),
) => {
  if (!isSafeNext(next)) next = settingsPage(next) ?? '/';

  const listed = desktopBridge()?.instances;
  const url = listed ? desktopInstanceUrl(listed, address, name) : address;

  // One the window doesn't know opens in the browser, since the window only shows its own.
  if (!url) {
    window.open(`${address}${next}`, '_blank', 'noopener');

    return true;
  }

  if (!(await answers(url))) return false;

  // A framed page leaves the switch, and signing in, to the app around it.
  if (!desktopBridge() && inInstanceFrame()) {
    askFrameToSwitch(url, next);

    return true;
  }

  const page = await openingPage(url, next);
  const desktop = desktopBridge();

  if (desktop) desktop.switchInstance(url, page === '/' ? undefined : page);
  else if (installedApp()) {
    // An unanswered frame keeps recovery controls available, as when the app reopens.
    if (url === window.location.origin) {
      showInstance(null);

      if (page !== '/') openHere(page);
    } else resumeInstance(url, page);
  } else window.location.assign(`${url}${page}`);

  return true;
};

/** Back to this computer's own instance, at `next` there. */
export const switchHome = (next: string) => {
  const home = homeOf(desktopBridge()?.instances ?? []);

  return home ? switchInstance(home.url, next) : Promise.resolve(false);
};
