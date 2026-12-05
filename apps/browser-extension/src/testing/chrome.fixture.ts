import {
  encodeExtensionCode,
  ExtensionCaptureSchema,
} from '@visor/shared/browser/browser-extension';
import type { ExtensionInstance } from '@visor/shared/browser/browser-extension';

import { installDomCapture } from '../capture/dom';
import { cancelPicker, installPicker } from '../capture/picker';
import { pageSnapshot } from '../capture/screenshot';

const event = <T extends unknown[]>() => {
  const listeners: ((...args: T) => void)[] = [];

  return {
    addListener: (listener: (...args: T) => void) => listeners.push(listener),
    emit: (...args: T) => {
      for (const listener of listeners) listener(...args);
    },
  };
};

export const chromeFixture = () => {
  const tabs = new Map<number, chrome.tabs.Tab>([
    [
      1,
      {
        id: 1,
        windowId: 10,
        active: true,
        url: 'https://source.test/page?token=private#fragment',
      } as chrome.tabs.Tab,
    ],
    [3, { id: 3, windowId: 10, active: false, url: 'https://other.test/' } as chrome.tabs.Tab],
  ]);

  const stored: Record<string, unknown> = {};
  const pairingId = crypto.randomUUID();
  const receiverId = crypto.randomUUID();
  const token = 't'.repeat(43);

  const local: Record<string, unknown> = {
    'visor-backend-pairing': {
      id: pairingId,
      origin: 'http://localhost:3141',
      name: 'Local Visor',
      token,
    },
  };

  const code = encodeExtensionCode({ origin: 'http://localhost:3141', claim: 's'.repeat(43) });
  const fetches: { url: URL; init?: RequestInit }[] = [];

  const documents = new Map([
    [1, 'source-document'],
    [3, 'other-document'],
  ]);

  const updated =
    event<
      [
        number,
        Parameters<Parameters<typeof chrome.tabs.onUpdated.addListener>[0]>[1],
        chrome.tabs.Tab?,
      ]
    >();

  const activated = event<[{ tabId: number; windowId: number }]>();
  const removed = event<[number]>();
  const revoked = event<[]>();
  const granted = event<[]>();
  const requests: unknown[] = [];
  const badges = new Map<number, string>();
  const titles = new Map<number, string>();
  const pickers: string[] = [];

  const state = {
    granted: true,
    trustedStorage: false,
    auth: true,
    receivers: [{ id: receiverId, name: 'Desktop' }],
    onFetch: async (_url: URL, _init?: RequestInit): Promise<Response | undefined> => undefined,
    instances: [
      { name: 'Local Visor', url: 'http://localhost:3141', availability: 'available' },
    ] as ExtensionInstance[],
    conversation: { key: 'chat:1', title: 'Conversation' },
    viewport: { width: 800, height: 600, scrollX: 0, scrollY: 0 },
    screenshotImage: 'iVBORw0KGgoAAAAAAAAA',
    screenshotCount: 0,
    snapshotCount: 0,
    cancelCount: 0,
    onScreenshot: () => {},
    onContext: () => {},
    onSnapshot: async (_count: number) => {},
    onPermission: async () => {},
    onTab: async (_tabId: number) => {},
  };

  const get = async (id: number) => {
    await state.onTab(id);

    const tab = tabs.get(id);

    if (!tab) throw new Error('No tab');

    return { ...tab };
  };

  const api = {
    runtime: {
      id: 'extension',
      getURL: (path: string) => `chrome-extension://extension/${path}`,
      onMessage: event<[]>(),
    },
    storage: {
      local: {
        setAccessLevel: async ({ accessLevel }: { accessLevel: string }) => {
          state.trustedStorage = accessLevel === 'TRUSTED_CONTEXTS';
        },
        get: async () => structuredClone(local),
        set: async (values: Record<string, unknown>) => {
          Object.assign(local, structuredClone(values));
        },
        remove: async (key: string) => {
          delete local[key];
        },
      },
      session: {
        get: async () => structuredClone(stored),
        set: async (values: Record<string, unknown>) => {
          Object.assign(stored, structuredClone(values));
        },
        remove: async (keys: string | string[]) => {
          for (const key of typeof keys === 'string' ? [keys] : keys) delete stored[key];
        },
      },
    },
    permissions: {
      contains: async ({ origins }: { origins: string[] }) => {
        await state.onPermission();

        return state.granted && origins[0] === 'http://localhost/*';
      },
      onAdded: granted,
      onRemoved: revoked,
    },
    action: {
      setBadgeText: async ({ tabId, text }: { tabId: number; text: string }) => {
        badges.set(tabId, text);
      },
      setBadgeBackgroundColor: async () => {},
      setBadgeTextColor: async () => {},
      setTitle: async ({ tabId, title }: { tabId: number; title: string }) => {
        titles.set(tabId, title);
      },
    },
    tabs: {
      get,
      query: async (query: chrome.tabs.QueryInfo) => {
        if (query.url) throw new Error('Unexpected backend tab query');

        return [...tabs.values()].filter((tab) => tab.active && tab.windowId === query.windowId);
      },
      captureVisibleTab: async (windowId: number) => {
        if (windowId !== 10) throw new Error('Wrong window');

        state.screenshotCount++;
        state.onScreenshot();

        return `data:image/png;base64,${state.screenshotImage}`;
      },
      onUpdated: updated,
      onActivated: activated,
      onRemoved: removed,
    },
    windows: {
      onRemoved: event<[number]>(),
    },
    scripting: {
      executeScript: async (injection: {
        target: chrome.scripting.InjectionTarget;
        func: unknown;
        args?: unknown[];
        world: string;
      }) => {
        const { tabId, documentIds } = injection.target;
        const tab = await get(tabId);
        const documentId = documents.get(tabId);

        if (injection.world !== 'ISOLATED' || (documentIds && documentIds[0] !== documentId)) {
          throw new Error('Document missing');
        }

        let result: unknown;

        if (injection.func === installDomCapture) {
          result = undefined;
        } else if (injection.func === pageSnapshot) {
          state.snapshotCount++;
          await state.onSnapshot(state.snapshotCount);

          result = {
            url: tab.url,
            title: 'Source',
            ...state.viewport,
            visible: true,
          };
        } else if (injection.func === installPicker) {
          pickers.push(String(injection.args?.[0]));
        } else if (injection.func === cancelPicker) {
          state.cancelCount++;
        } else {
          throw new Error('Unexpected injection');
        }

        return [{ frameId: 0, documentId, result }];
      },
    },
  };

  const fetcher: typeof fetch = Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);

      fetches.push({ url, init });

      const custom = await state.onFetch(url, init);

      if (custom) return custom;

      if (url.origin !== 'http://localhost:3141') throw new Error('Unexpected backend');

      if (url.pathname === '/api/browser-extension/client/redeem') {
        return Response.json({ id: crypto.randomUUID(), token, origin: url.origin });
      }

      if (!state.auth) return new Response(null, { status: 401 });

      if (new Headers(init?.headers).get('Authorization') !== `Bearer ${token}`) {
        throw new Error('Missing capability');
      }

      if (url.pathname.endsWith('/disconnect')) return Response.json({ revoked: true });

      if (url.pathname.endsWith('/instances')) return Response.json({ instances: state.instances });

      if (url.pathname.endsWith('/conversations')) {
        state.onContext();

        return Response.json({ conversations: [state.conversation], receivers: state.receivers });
      }

      if (url.pathname.endsWith('/captures')) {
        const request = ExtensionCaptureSchema.parse(
          JSON.parse(typeof init?.body === 'string' ? init.body : ''),
        );

        if (
          request.key !== state.conversation.key ||
          !state.receivers.some((receiver) => receiver.id === request.receiverId)
        ) {
          return new Response(null, { status: 409 });
        }

        requests.push({ ...request, action: 'capture' });

        return Response.json({ id: request.id, delivered: true });
      }

      throw new Error('Unexpected endpoint');
    },
    { preconnect: fetch.preconnect },
  );

  return {
    api: api as unknown as typeof chrome,
    fetcher,
    fetches,
    local,
    pairingId,
    receiverId,
    code,
    token,
    tabs,
    stored,
    documents,
    updated,
    activated,
    removed,
    revoked,
    granted,
    requests,
    badges,
    titles,
    pickers,
    state,
    popup: { id: 'extension', url: 'chrome-extension://extension/popup.html' },
    picker: {
      id: 'extension',
      tab: tabs.get(1),
      frameId: 0,
      documentId: 'source-document',
      documentLifecycle: 'active' as const,
      url: 'https://source.test/page',
    },
  };
};
