import { type Mock, spyOn } from 'bun:test';

import { resetLocalTimeZone, setLocalTimeZone } from '@internationalized/date';
import { User } from '@react-aria/test-utils';
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, configure, render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setDesktopKeys, setKeybindings } from '@visor/ui/keys/keymap';
import { resetPersistedStores } from '@visor/ui/state/persisted';
import { toastQueue } from '@visor/ui/toast';
import type { ComponentType, ReactElement, ReactNode } from 'react';
import { I18nProvider } from 'react-aria-components';
import { destroyAnnouncer } from 'react-aria/private/live-announcer/LiveAnnouncer';

export type RenderOptions = {
  /** Providers the component needs beyond the query client, like the app's preferences. */
  wrapper?: ComponentType<{ children: ReactNode }>;
  /** A client set up with the cache the component starts from; a fresh one by default. */
  queryClient?: QueryClient;
  /** Answers the component's fetches, as the browser harness's `fakeBackend` does. Anything it leaves fails. */
  handleRequest?: (request: Request) => Response | undefined | Promise<Response | undefined>;
  /** The IANA zone the test's dates read in, like `UTC`, until the test ends. */
  timeZone?: string;
};

// `waitFor` and `findBy` wait up to 5 seconds rather than Testing Library's 1, by a deadline as the
// server tests' `eventually` does, since a busy run stretches what takes a moment alone.
configure({ asyncUtilTimeout: 5000 });

/** A query client that fails at once, as a fixture's should, rather than retrying. */
export const testQueryClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

let fetches: Mock<typeof fetch> | undefined;

// Nothing in a component test reaches the network: what the test doesn't answer fails.
const answerFetches = (handleRequest: RenderOptions['handleRequest']) => {
  fetches?.mockRestore();

  const answer = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(new URL(String(input), location.href), init);
    const response = await handleRequest?.(request);

    if (!response) throw new Error(`No fixture answers ${request.method} ${request.url}`);

    return response;
  };

  fetches = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(answer, { preconnect: () => {} }),
  );
};

// What renders changed outside the DOM, put back newest first once the test ends.
const restores: (() => void)[] = [];

/** Puts back something a render changed outside the DOM, once the test ends. */
export const restoreAfterTest = (restore: () => void) => restores.push(restore);

/**
 * Reads dates in `timeZone` until the test ends, both `Date`'s and `@internationalized/date`'s, which
 * keeps the zone it first finds rather than reading `TZ` again.
 */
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

const keepOffNetwork = () => {
  // Not `instanceof Object`: in a parallel worker happy-dom's objects come from another realm.
  const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;
  const happyDom: unknown = Reflect.get(window, 'happyDOM');
  const settings: unknown = isObject(happyDom) ? Reflect.get(happyDom, 'settings') : null;

  if (!(isObject(settings) && 'navigation' in settings && 'fetch' in settings))
    throw new Error(
      "happy-dom's settings aren't on window.happyDOM, so its own loads could reach the network.",
    );

  const { navigation, fetch: loads } = settings as HappyDomSettings;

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

/**
 * Delivers the test's pending query notifications, unmounts what it rendered, clears the toasts,
 * removes React Aria's live region, clears its query clients, resets every persisted store and the keymap, clears
 * storage, and puts back `fetch` and whatever its renders asked to restore. The test preload runs it
 * after each test in a file with a DOM, so it holds when one process runs several files.
 */
export const resetComponentTest = () => {
  try {
    // Delivering one can render and schedule another, and can throw what the render threw.
    while (notifications.length) act(deliverNotifications);

    cleanup();
    // The app's one toast queue outlives a render, as it outlives a page in the app.
    toastQueue.clear();
    // React Aria's live region can announce from a timer; gone, it announces nothing after the DOM.
    destroyAnnouncer();

    for (const client of clients) client.clear();

    clients.clear();
    deliverNotifications();
    // Before `fetch` goes back, so a store that saves when it changes reaches no server.
    resetPersistedStores();
    setKeybindings(undefined);
    setDesktopKeys(false);
    localStorage.clear();
  } finally {
    // Even when the test's render threw, so its stub `fetch` and zone never reach a later file.
    fetches?.mockRestore();
    fetches = undefined;

    for (const restore of restores.splice(0).reverse()) restore();
  }
};

/**
 * Renders `ui` in this process's DOM, in English, with a query client. Only for a test file that
 * starts with a `@vitest-environment happy-dom` comment, which gives it a DOM of its own.
 */
export const renderComponent = (
  ui: ReactElement,
  {
    wrapper: Wrapper,
    queryClient = testQueryClient(),
    handleRequest,
    timeZone,
  }: RenderOptions = {},
) => {
  if (typeof document === 'undefined')
    throw new Error('A component test starts with a /** @vitest-environment happy-dom */ comment.');

  if (timeZone) setTestTimeZone(timeZone);

  answerFetches(handleRequest);
  keepOffNetwork();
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
    /** Types, clicks and presses keys as a person does. */
    user: userEvent.setup(),
    /** React Aria's pattern testers, like `aria.createTester('Menu', { root: trigger })`. */
    aria: new User({ interactionType: 'keyboard' }),
  };
};
