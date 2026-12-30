import { afterEach, expect, setSystemTime, spyOn, test } from 'bun:test';

import type { Harness } from '@earendil-works/pi-durable';
import { DEFAULT_SEARCH_ENGINE } from '@visor/shared/browser/search-engine';
import { RequestError } from '@visor/shared/responses';

import type { Engine } from '~/server/workflow/engine';

import { createBrowserActions } from './actions';
import type { DesktopBrowsers } from './desktop';
import type { DevServer } from './dev-servers';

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
    tools: { desktopBrowsers: {} as DesktopBrowsers },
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

const chatActions = (desktopBrowsers: Partial<DesktopBrowsers>) =>
  createBrowserActions({
    harness: {} as Harness,
    engine: { conversationFor: async () => ({ id: 7 }) } as unknown as Engine,
    tools: { desktopBrowsers: desktopBrowsers as DesktopBrowsers },
    searchEngine: async () => DEFAULT_SEARCH_ENGINE,
    favorites: async () => [],
  });

test('the globe opens the pane at an optional address, and gives it 20 seconds', async () => {
  const opened: { id: string; url?: string }[] = [];
  const timeout = spyOn(AbortSignal, 'timeout');

  const actions = chatActions({
    available: () => true,
    open: async (id, url) => {
      opened.push({ id, url });

      return 'page';
    },
  });

  await actions.openBrowser('chat');
  await actions.openBrowser('chat', 'https://example.com/');
  expect(opened).toEqual([
    { id: '7', url: undefined },
    { id: '7', url: 'https://example.com/' },
  ]);
  expect(timeout).toHaveBeenCalledWith(20_000);
  timeout.mockRestore();
});

test('without a window the globe says the pane needs the desktop app', async () => {
  const failure = chatActions({ available: () => false }).openBrowser('chat');

  await expect(failure).rejects.toBeInstanceOf(RequestError);
  await expect(failure).rejects.toThrow('The browser pane needs the desktop app.');
});

test('pickInBrowser forwards the requested tab and reports when that tab is not ready yet', async () => {
  const seen: (string | undefined)[] = [];

  const actions = chatActions({
    get: () => ({ id: 'tab-1', url: '', tabs: [], active: 'tab-1' }),
    target: async (_id, _signal, tab) => {
      seen.push(tab);

      return undefined;
    },
  });

  await expect(
    actions.pickInBrowser('chat', 'element', AbortSignal.timeout(1000), 'tab-2'),
  ).rejects.toThrow('That browser tab is not ready yet. Try again.');
  expect(seen).toEqual(['tab-2']);
});
