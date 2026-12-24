import { spyOn } from 'bun:test';
import type { Mock } from 'bun:test';

import { resetLocalTimeZone, setLocalTimeZone } from '@internationalized/date';
import { User } from '@react-aria/test-utils';
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, configure, render } from '@testing-library/react/pure';
import userEvent from '@testing-library/user-event';
import { setDesktopKeys, setKeybindings } from '@visor/ui/keys/keymap';
import { resetPersistedStores } from '@visor/ui/state/persisted';
import { toastQueue } from '@visor/ui/toasts/toast';
import type { ComponentType, ReactElement, ReactNode } from 'react';
import { I18nProvider } from 'react-aria-components';
import { destroyAnnouncer } from 'react-aria/private/live-announcer/LiveAnnouncer';
import * as z from 'zod/mini';

export type RenderOptions = {
  wrapper?: ComponentType<{ children: ReactNode }>;
  queryClient?: QueryClient;
  handleRequest?: (request: Request) => Response | undefined | Promise<Response | undefined>;
  timeZone?: string;
};

// Raise Testing Library's 1 s default for waitFor/findBy so busy parallel runs don't flake.
configure({ asyncUtilTimeout: 5000 });

// oxlint-disable-next-line visor/comments -- React reads this global to know act() is in use
// The `pure` build adds no hooks, so the preload can load this from inside one; React still needs to
// know renders run inside act(), which the main build would have set up.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

export const testQueryClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

let fetches: Mock<typeof fetch> | undefined;

const answerFetches = (handleRequest: RenderOptions['handleRequest']) => {
  fetches?.mockRestore();

  const answer = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const request = new Request(new URL(url, location.href), init);
    const response = await handleRequest?.(request);

    if (!response) throw new Error(`No fixture answers ${request.method} ${request.url}`);

    return response;
  };

  fetches = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(answer, { preconnect: () => {} }),
  );
};

const restores: (() => void)[] = [];

export const restoreAfterTest = (restore: () => void) => restores.push(restore);

// @internationalized/date caches the initial local timezone and ignores later TZ changes.
export const setTestTimeZone = (timeZone: string) => {
  const zone = process.env.TZ;

  process.env.TZ = timeZone;
  setLocalTimeZone(timeZone);
  restoreAfterTest(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;

    resetLocalTimeZone();
  });
};

// happy-dom's own loads, like a page a link opens in a new window, go past the `fetch` stub, so
// it opens no pages and answers whatever else it asks for itself with a 404.
type HappyDomSettings = {
  device: { prefersColorScheme: string };
  navigation: Record<
    'disableMainFrameNavigation' | 'disableChildFrameNavigation' | 'disableChildPageNavigation',
    boolean
  >;
  fetch: {
    interceptor: {
      beforeAsyncRequest: (context: {
        request: Request;
        window: { Response: typeof Response };
      }) => Promise<Response>;
    } | null;
  };
};

const SettingsShapeSchema = z.object({
  device: z.object({}),
  navigation: z.object({}),
  fetch: z.object({}),
});

const HappyDomSchema = z.object({
  happyDOM: z.object({
    settings: z.custom<HappyDomSettings>(
      (value) => z.safeParse(SettingsShapeSchema, value).success,
    ),
  }),
});

const settleHappyDom = () => {
  const happyDom = z.safeParse(HappyDomSchema, window);

  if (!happyDom.success) {
    throw new Error(
      "happy-dom's settings aren't on window.happyDOM, so its own loads could reach the network.",
    );
  }

  const { device, navigation, fetch: loads } = happyDom.data.happyDOM.settings;

  // oxlint-disable-next-line visor/comments -- happy-dom says light unless told
  // Dark, so Auto, the default theme, draws One Dark as in the browser tests.
  device.prefersColorScheme = 'dark';

  navigation.disableMainFrameNavigation = true;
  navigation.disableChildFrameNavigation = true;
  navigation.disableChildPageNavigation = true;
  loads.interceptor = {
    beforeAsyncRequest: async ({ request, window: page }) =>
      new page.Response(`No fixture answers ${request.method} ${request.url}`, { status: 404 }),
  };
};

// TanStack Query delivers notifications from a timer, which can fire after the file's DOM is gone
// and render into nothing. Held here, the reset delivers them before it unmounts.
const notifications: (() => void)[] = [];
const clients = new Set<QueryClient>();
let holding = false;

const deliverNotifications = () => {
  for (const notify of notifications.splice(0)) notify();
};

const holdNotifications = (queryClient: QueryClient) => {
  clients.add(queryClient);

  if (holding) return;

  holding = true;
  notifyManager.setScheduler((notify) => {
    notifications.push(notify);
    setTimeout(deliverNotifications, 0);
  });
  restoreAfterTest(() => {
    holding = false;
    notifyManager.setScheduler((notify) => setTimeout(notify, 0));
  });
};

export const resetComponentTest = () => {
  try {
    // Flushing notifications can schedule more notifications during render.
    while (notifications.length) act(deliverNotifications);

    cleanup();
    toastQueue.clear();
    // React Aria's live region can announce from a timer; gone, it announces nothing after the DOM.
    destroyAnnouncer();

    for (const client of clients) client.clear();

    clients.clear();
    deliverNotifications();
    // Reset before restoring fetch so store subscribers cannot hit the network.
    resetPersistedStores();
    setKeybindings(undefined);
    setDesktopKeys(false);
    localStorage.clear();
  } finally {
    fetches?.mockRestore();
    fetches = undefined;

    for (const restore of restores.splice(0).reverse()) restore();
  }
};

export const renderComponent = (
  ui: ReactElement,
  {
    wrapper: Wrapper,
    queryClient = testQueryClient(),
    handleRequest,
    timeZone,
  }: RenderOptions = {},
) => {
  if (typeof document === 'undefined') {
    throw new Error('A component test starts with a /** @vitest-environment happy-dom */ comment.');
  }

  if (timeZone) setTestTimeZone(timeZone);

  answerFetches(handleRequest);
  settleHappyDom();
  holdNotifications(queryClient);

  const Providers = ({ children }: { children: ReactNode }) => (
    <I18nProvider locale="en-US">
      <QueryClientProvider client={queryClient}>
        {Wrapper ? <Wrapper>{children}</Wrapper> : children}
      </QueryClientProvider>
    </I18nProvider>
  );

  return {
    ...render(ui, { wrapper: Providers }),
    queryClient,
    user: userEvent.setup(),
    aria: new User({ interactionType: 'keyboard' }),
  };
};
