/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';

import type { Ticket } from '@visor/shared/chats/ticket';
import { testQueryClient } from '@visor/testing/render.fixture';
import { toastViews } from '@visor/ui/toasts/toast';

import { openInDesktopBrowser } from './open-url';
import { syncDesktopBrowsers } from './views';
import { defineFakeWebview } from './webview.fixture';

const ARTIFACT_ID = 'Pegyn9nkfvQ1RM5TEmgawf';
const ARTIFACT_URL = `https://claude.ai/artifact/${ARTIFACT_ID}`;

const { FakeWebview } = defineFakeWebview();

const loaded: string[] = [];
let loadSpy: { mockRestore: () => void } | undefined;

const ticket = (key: string, browser: Ticket['browser']): Ticket =>
  ({
    key,
    kind: 'chat',
    browser,
  }) as Ticket;

const handlers = {
  newWindow: () => {},
  close: () => {},
  frameMessage: async () => undefined,
};

let savedFetch: typeof globalThis.fetch;

const stubFetch = (handler: (request: Request) => Promise<Response> | Response) => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string'
        ? new URL(input, 'http://localhost')
        : input instanceof URL
          ? input
          : new URL(input.url);

    return handler(new Request(url, init));
  }) as typeof globalThis.fetch;
};

const jsonOk = () =>
  new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

beforeEach(() => {
  loaded.length = 0;
  loadSpy = spyOn(FakeWebview.prototype, 'loadURL').mockImplementation((url: string) => {
    loaded.push(url);
  });
  toastViews.setState({});
  savedFetch = globalThis.fetch;
  syncDesktopBrowsers([], [], handlers, [], undefined, false);
});

afterEach(() => {
  loadSpy?.mockRestore();
  globalThis.fetch = savedFetch;
  syncDesktopBrowsers([], [], handlers, [], undefined, false);
});

test('opens a new conversation browser pane directly at the URL and reveals hidden layout', async () => {
  const requests: { path: string; body: unknown }[] = [];
  let revealed = false;

  stubFetch(async (request) => {
    const path = new URL(request.url).pathname;

    if (path === '/api/tickets/PROJ-1/open-browser') {
      requests.push({ path, body: await request.json() });

      return jsonOk();
    }

    return jsonOk();
  });

  await openInDesktopBrowser({
    target: { key: 'PROJ-1' },
    url: ARTIFACT_URL,
    client: testQueryClient(),
    onReveal: () => {
      revealed = true;
    },
  });

  expect(revealed).toBe(true);
  expect(requests).toEqual([
    { path: '/api/tickets/PROJ-1/open-browser', body: { url: ARTIFACT_URL } },
  ]);
});

test('selects an existing tab already showing the same Claude artifact', async () => {
  const browser = {
    id: '00000000-0000-4000-8000-000000000001',
    url: 'http://localhost:5173',
    active: '00000000-0000-4000-8000-000000000001',
    tabs: [
      { id: '00000000-0000-4000-8000-000000000001', url: 'http://localhost:5173', title: 'App' },
      {
        id: '00000000-0000-4000-8000-000000000001-aaaa1111',
        url: `${ARTIFACT_URL}/?version=3`,
        title: 'Design canvas',
      },
    ],
  };

  const tabChanges: unknown[] = [];

  stubFetch(async (request) => {
    if (new URL(request.url).pathname === '/api/tickets/PROJ-2/browser-tab') {
      tabChanges.push(await request.json());
    }

    return jsonOk();
  });

  await openInDesktopBrowser({
    target: { key: 'PROJ-2', browser },
    url: ARTIFACT_URL,
    client: testQueryClient(),
    sameTab: (tabUrl) => tabUrl.startsWith(`${ARTIFACT_URL}/`),
  });

  expect(tabChanges).toEqual([
    { action: 'select', tab: '00000000-0000-4000-8000-000000000001-aaaa1111' },
  ]);
});

test('loads directly into an empty active tab and opens a new tab when active tab is in use', async () => {
  const emptyId = '00000000-0000-4000-8000-000000000002';

  const emptyBrowser = {
    id: emptyId,
    url: '',
    active: emptyId,
    tabs: [{ id: emptyId, url: '', title: '' }],
  };

  syncDesktopBrowsers([ticket('PROJ-3', emptyBrowser)], [], handlers, [], undefined, false);
  loaded.length = 0;

  await openInDesktopBrowser({
    target: { key: 'PROJ-3', browser: emptyBrowser },
    url: ARTIFACT_URL,
    client: testQueryClient(),
  });

  expect(loaded).toEqual([ARTIFACT_URL]);

  const busyBrowser = {
    id: emptyId,
    url: 'http://localhost:5173',
    active: emptyId,
    tabs: [{ id: emptyId, url: 'http://localhost:5173', title: 'App' }],
  };

  const added: { action: string; tab: string }[] = [];

  stubFetch(async (request) => {
    if (new URL(request.url).pathname === '/api/tickets/PROJ-3/browser-tab') {
      added.push((await request.json()) as { action: string; tab: string });
    }

    return jsonOk();
  });

  loaded.length = 0;
  await openInDesktopBrowser({
    target: { key: 'PROJ-3', browser: busyBrowser },
    url: ARTIFACT_URL,
    client: testQueryClient(),
  });

  expect(added).toEqual([
    { action: 'add', tab: expect.stringMatching(new RegExp(`^${emptyId}-`)) },
  ]);
  expect(loaded).toContain(ARTIFACT_URL);
});

test('opens externally instead of replacing an existing pane active tab when no local view is synced', async () => {
  const browser = {
    id: '00000000-0000-4000-8000-000000000003',
    url: 'http://localhost:5173',
    active: '00000000-0000-4000-8000-000000000003',
    tabs: [
      { id: '00000000-0000-4000-8000-000000000003', url: 'http://localhost:5173', title: 'App' },
    ],
  };

  const requests: string[] = [];
  const opened: unknown[][] = [];

  const openSpy = spyOn(window, 'open').mockImplementation((...args) => {
    opened.push(args);

    return null;
  });

  stubFetch((request) => {
    requests.push(new URL(request.url).pathname);

    return jsonOk();
  });

  try {
    await openInDesktopBrowser({
      target: { key: 'PROJ-5', browser },
      url: ARTIFACT_URL,
      client: testQueryClient(),
    });

    expect(requests).toEqual([]);
    expect(opened).toEqual([[ARTIFACT_URL, '_blank', 'noopener,noreferrer']]);
  } finally {
    openSpy.mockRestore();
  }
});

test('toasts with an external fallback action when opening the desktop pane fails', async () => {
  const opened: unknown[][] = [];

  const openSpy = spyOn(window, 'open').mockImplementation((...args) => {
    opened.push(args);

    return null;
  });

  stubFetch(async (request) => {
    if (new URL(request.url).pathname === '/api/tickets/PROJ-4/open-browser') {
      return new Response(JSON.stringify({ error: 'The browser pane needs the desktop app.' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return jsonOk();
  });

  try {
    await openInDesktopBrowser({
      target: { key: 'PROJ-4' },
      url: ARTIFACT_URL,
      client: testQueryClient(),
    });

    const notice = Object.values(toastViews.getState()).at(-1);

    expect(notice?.title).toBe("Couldn't open the browser");
    expect(notice?.action?.label).toBe('Open in browser');
    notice?.action?.onPress();
    expect(opened).toEqual([[ARTIFACT_URL, '_blank', 'noopener,noreferrer']]);
  } finally {
    openSpy.mockRestore();
  }
});
