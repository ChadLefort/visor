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
  framable,
  inInstanceFrame,
  installedApp,
  resumeInstance,
  showInstance,
} from './frame';
import { rememberOfflineInstances } from './recovery';

export const useLinkedNow = () =>
  useQuery({
    queryKey: ['instances', 'now'],
    queryFn: ({ signal }) => request('/api/link/now', LinkedNowSchema, { signal }),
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

/** A browser's server list leaves out its own server, so it's added by the name Settings gives it or its host name. */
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

/** An instance that doesn't answer would leave the window on a page that never loads. */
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

// Asked again right before leaving, so one that went down since the last check isn't opened. This computer's own, the current one and a framed page skip it.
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

// A linked instance opens signed in, at a one-time page this one asks it for. `elsewhere` is a
// page open at another address than the group knows its instance by, like a reverse proxy's set
// after linking: the others list only that address in their CSP, so they refuse this page's frame.
const opening = async (url: string, next: string) => {
  const here = window.location.origin;

  if (url === here || isLoopbackHost(new URL(url).hostname))
    return { page: next, elsewhere: false };

  try {
    const { url: page, from } = await post('/api/link/sign-in', LinkSignInSchema, { url, next });
    const signed = new URL(page);

    return {
      page: signed.origin === url ? `${signed.pathname}${signed.search}` : next,
      elsewhere: from !== here,
    };
  } catch {
    return { page: next, elsewhere: false };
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

/** From a frame, `openHere` opens `next`, which reloads the app unless the caller can route in place. */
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

  const { page, elsewhere } = await opening(url, next);
  const desktop = desktopBridge();

  if (desktop) desktop.switchInstance(url, page === '/' ? undefined : page);
  // An instance that would refuse the frame is gone to as a browser tab goes: one on another site,
  // or any while this page is open elsewhere.
  else if (installedApp() && framable(url) && !elsewhere) {
    // An unanswered frame keeps recovery controls available, as when the app reopens.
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
