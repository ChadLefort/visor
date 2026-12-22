import { afterEach, expect, setSystemTime, spyOn, test } from 'bun:test';

import type { Harness } from '@earendil-works/pi-durable';
import { DEFAULT_SEARCH_ENGINE } from '@visor/shared/browser/search-engine';
import { RequestError } from '@visor/shared/responses';

import { PaneRefusedError } from '~/server/link/pane';
import type { Engine } from '~/server/workflow/engine';

import { createBrowserActions } from './actions';
import type { DesktopBrowsers } from './desktop';
import type { DevServer } from './dev-servers';
import { createChatPanes } from './panes';
import type { ChatPanes } from './panes';
import { MAC, paneBrowser, relayedPanesFixture } from './relay/link.fixture';
import type { PaneCall } from './relay/link.fixture';

afterEach(() => {
  setSystemTime();
});

const SERVER: DevServer = {
  port: 5173,
  url: 'http://localhost:5173/',
  title: 'Aperture',
  command: 'node',
};

const devServersOf = (listDevServers: (signal: AbortSignal) => Promise<DevServer[]>) =>
  createBrowserActions({
    harness: {} as Harness,
    engine: {} as Engine,
    tools: { desktopBrowsers: {} as DesktopBrowsers, panes: {} as ChatPanes },
    listDevServers,
    searchEngine: async () => DEFAULT_SEARCH_ENGINE,
    favorites: async () => [],
  }).devServers;

test("a favorite's icon loads from its site though the browser never reported it, and no other does", async () => {
  using site = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () => new Response('icon', { headers: { 'content-type': 'image/png' } }),
  });

  const { favicon } = createBrowserActions({
    harness: {} as Harness,
    engine: {} as Engine,
    tools: {
      desktopBrowsers: { favicon: async () => undefined } as unknown as DesktopBrowsers,
      panes: {} as ChatPanes,
    },
    searchEngine: async () => DEFAULT_SEARCH_ENGINE,
    favorites: async () => [
      { url: site.url.href, title: 'Aperture', icon: `${site.url.href}icon.png` },
    ],
  });

  const signal = AbortSignal.timeout(5000);

  expect(await favicon(`${site.url.href}icon.png`, signal)).toMatchObject({ type: 'image/png' });
  expect(await favicon(`${site.url.href}other.png`, signal)).toBeUndefined();
});

test('panes polling close together share one look at the ports, and look again after it', async () => {
  let looks = 0;

  const devServers = devServersOf(async () => {
    looks += 1;

    return [SERVER];
  });

  const page = () => new AbortController().signal;

  setSystemTime(new Date('2026-11-13T09:00:00.000Z'));
  expect(await devServers(page())).toEqual([SERVER]);
  expect(await devServers(page())).toEqual([SERVER]);
  expect(looks).toBe(1);

  setSystemTime(new Date('2026-11-13T09:00:05.000Z'));
  expect(await devServers(page())).toEqual([SERVER]);
  expect(looks).toBe(2);
});

test('a page that goes away stops waiting, and the look still answers the next one', async () => {
  const look = Promise.withResolvers<DevServer[]>();
  let looks = 0;

  const devServers = devServersOf(() => {
    looks += 1;

    return look.promise;
  });

  const gone = new AbortController();
  const first = devServers(gone.signal);
  const next = devServers(new AbortController().signal);

  gone.abort(new Error('The page went away.'));
  look.resolve([SERVER]);

  await expect(first).rejects.toThrow('The page went away.');
  expect(await next).toEqual([SERVER]);
  expect(looks).toBe(1);
});

const relayedActions = (answer: (call: PaneCall) => unknown) => {
  const { panes, calls, signals } = relayedPanesFixture(answer);

  const own = {
    window: false,
    tabs: [] as string[],
    opened: [] as { id: string; url?: string }[],
  };

  const noWindow = {
    available: () => own.window,
    stop: () => {},
    open: async (id: string, url?: string) => void own.opened.push({ id, url }),
    changeTab: async (id: string) => void own.tabs.push(id),
  } as unknown as DesktopBrowsers;

  const release = panes.connect(MAC);

  const actions = createBrowserActions({
    harness: {} as Harness,
    engine: { conversationFor: async () => ({ id: 7 }) } as unknown as Engine,
    tools: { desktopBrowsers: noWindow, panes: createChatPanes(noWindow, panes) },
    searchEngine: async () => DEFAULT_SEARCH_ENGINE,
    favorites: async () => [],
  });

  return { actions, calls, signals, panes, own, release };
};

test("the globe opens the chat's pane on the computer whose window shows it, and its tabs follow", async () => {
  const { actions, calls, panes } = relayedActions((call) =>
    call.operation === 'tab' ? { browser: null } : { browser: paneBrowser() },
  );

  await actions.openBrowser('chat');
  expect(panes.get('7')).toMatchObject({
    partition: paneBrowser().partition,
    host: { name: 'Mac' },
  });

  await actions.browserTab(
    'chat',
    { action: 'close', tab: paneBrowser().id },
    AbortSignal.timeout(1000),
  );
  expect(calls.map((call) => call.operation)).toEqual(['open', 'tab']);
  expect(panes.get('7')).toBeUndefined();
});

test("a pane on another computer turns down popup messages and picking, in Visor's words", async () => {
  const { actions } = relayedActions(() => ({ browser: paneBrowser() }));

  await actions.openBrowser('chat');
  await expect(
    actions.frameMessage('chat', {} as never, AbortSignal.timeout(1000)),
  ).rejects.toThrow("Popups can't message their opener in a pane on another computer yet.");
  await expect(actions.pickInBrowser('chat', 'view', AbortSignal.timeout(1000))).rejects.toThrow(
    "Picking doesn't work in a pane on another computer yet.",
  );
});

test("the globe leaves a pane on another computer to its operation's deadline, and gives this instance's own 20 seconds", async () => {
  const timeout = spyOn(AbortSignal, 'timeout');
  const linked = relayedActions(() => ({ browser: paneBrowser() }));

  await linked.actions.openBrowser('chat');
  expect(linked.signals).toEqual([undefined]);
  expect(timeout).not.toHaveBeenCalled();

  const { actions, own, release } = relayedActions(() => ({ browser: paneBrowser() }));

  release?.();
  own.window = true;
  await actions.openBrowser('chat');
  expect(own.opened).toEqual([{ id: '7', url: undefined }]);
  expect(timeout).toHaveBeenCalledWith(20_000);
  timeout.mockRestore();
});

test('forwards an optional starting URL when opening own or relayed browser panes', async () => {
  const url = 'https://claude.ai/artifact/Pegyn9nkfvQ1RM5TEmgawf';
  const linked = relayedActions(() => ({ browser: paneBrowser() }));

  await linked.actions.openBrowser('chat', url);
  expect(linked.calls).toEqual([{ url: MAC, operation: 'open', body: { conversation: '7', url } }]);

  const own = relayedActions(() => ({ browser: paneBrowser() }));

  own.release?.();
  own.own.window = true;
  await own.actions.openBrowser('chat', url);
  expect(own.own.opened).toEqual([{ id: '7', url }]);
});

test("the owner hears to turn the setting on when that computer's pane is off", async () => {
  const { actions } = relayedActions(() => {
    throw new PaneRefusedError({ code: 'off' });
  });

  const failure = actions.openBrowser('chat');

  await expect(failure).rejects.toBeInstanceOf(RequestError);
  await expect(failure).rejects.toThrow(
    "The other computer doesn't let linked instances use its browser pane yet. Turn that on in its Settings, Browser.",
  );
});

test("the owner hears a pane that never appeared, or failed, in Visor's words", async () => {
  for (const [code, message] of [
    [
      'pane-missing',
      "The browser pane on the other computer didn't appear. Open this chat in that computer's Visor window, or set a Chrome debugging address in Settings, Browser.",
    ],
    ['failed', "The browser pane on the other computer couldn't do that. Try again."],
  ] as const) {
    const { actions } = relayedActions(() => {
      throw new PaneRefusedError({ code });
    });

    const failure = actions.openBrowser('chat');

    await expect(failure).rejects.toBeInstanceOf(RequestError);
    await expect(failure).rejects.toThrow(message);
  }
});

test("once the other computer's window closes, this instance's own window has the chat's tabs", async () => {
  const { actions, calls, own, release } = relayedActions(() => ({ browser: paneBrowser() }));

  await actions.openBrowser('chat');
  release?.();
  own.window = true;

  await actions.browserTab(
    'chat',
    { action: 'select', tab: paneBrowser().id },
    AbortSignal.timeout(1000),
  );
  expect(own.tabs).toEqual(['7']);
  expect(calls.map((call) => call.operation)).toEqual(['open']);
});

test('pickInBrowser forwards the requested tab and reports when that tab is not ready yet', async () => {
  const seen: (string | undefined)[] = [];
  const { panes } = relayedPanesFixture(() => ({ browser: paneBrowser() }));

  const own = {
    available: () => true,
    get: () => paneBrowser(),
    debuggerUrl: async (_id: string, _signal: AbortSignal, tab?: string) => {
      seen.push(tab);

      return undefined;
    },
  } as unknown as DesktopBrowsers;

  const actions = createBrowserActions({
    harness: {} as Harness,
    engine: { conversationFor: async () => ({ id: 7 }) } as unknown as Engine,
    tools: { desktopBrowsers: own, panes: createChatPanes(own, panes) },
    searchEngine: async () => DEFAULT_SEARCH_ENGINE,
    favorites: async () => [],
  });

  await expect(
    actions.pickInBrowser('chat', 'element', AbortSignal.timeout(1000), 'tab-2'),
  ).rejects.toThrow('That browser tab is not ready yet. Try again.');
  expect(seen).toEqual(['tab-2']);
});
