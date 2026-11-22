import { afterEach, expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';

import { PaneRefusedError } from '@/server/link/pane';
import type { Vault } from '@/server/vault/bitwarden';
import { ItemDoc } from '@/server/workflow/documents';

import { fakeApi, fakeChrome, stopFakeChromes } from './context.fixture';
import { type DesktopBrowsers, PaneMissing } from './desktop';
import { createChatPanes } from './panes';
import type { RelayedPanes } from './relay/client';
import { MAC, paneBrowser, relayedPanesFixture } from './relay/link.fixture';
import { resolveBrowserScope } from './scope';

const vault = {} as Vault;

// The resolver over this instance's own panes and linked computers' ones, as the app builds it.
const resolverFor = (
  desktopBrowsers: DesktopBrowsers,
  relayedPanes: RelayedPanes,
  settings: Parameters<typeof resolveBrowserScope>[2],
  chatVault: Vault,
) =>
  resolveBrowserScope(
    desktopBrowsers,
    createChatPanes(desktopBrowsers, relayedPanes),
    settings,
    chatVault,
  );

afterEach(stopFakeChromes);

const apiFor = (item: Record<string, unknown>) =>
  ({
    conversationId: 'conversation-1',
    snapshot: async (doc: unknown) => (doc === ItemDoc ? { item } : undefined),
  }) as unknown as ToolExecutionApi;

const resolve = (item: Record<string, unknown>, desktop = false) => {
  const desktopBrowsers = {
    available: () => desktop,
    endpoint: 'http://127.0.0.1:9333',
    pages: async () => new Set<string>(),
    open: async () => 'page',
  } as unknown as DesktopBrowsers;

  const settings = async () => ({ chromeEndpoint: 'http://127.0.0.1:9222' });

  return resolverFor(
    desktopBrowsers,
    relayedPanesFixture().panes,
    settings,
    vault,
  )(apiFor(item), BACKGROUND_CONTEXT);
};

test('only general chats get the vault, in either browser', async () => {
  for (const desktop of [false, true]) {
    expect(await resolve({ kind: 'chat' }, desktop)).toMatchObject({ vault });

    for (const item of [
      { kind: 'chat', repository: '/repo' },
      { kind: 'chat', workspace: '/repo/.worktrees/x' },
      { kind: 'ticket', repository: '/repo' },
      { kind: 'task' },
    ]) {
      expect((await resolve(item, desktop)).vault).toBeUndefined();
    }
  }
});

test('a project chat working in its folder fills credentials from that folder', async () => {
  expect(await resolve({ kind: 'chat', sourceRepo: '/repo' })).toMatchObject({
    workspace: '/repo',
  });
  expect(
    await resolve({ kind: 'chat', sourceRepo: '/repo', workspace: '/repo/.worktrees/x' }),
  ).toMatchObject({ workspace: '/repo/.worktrees/x' });
});

test('a conversation whose pane never appears tries the pane again while configured Chrome is closed', async () => {
  const missing = new PaneMissing('The pane never appeared.');

  const desktopBrowsers = {
    available: () => true,
    endpoint: 'http://127.0.0.1:9333',
    get: () => undefined,
    pages: async () => new Set<string>(),
    open: async () => {
      throw missing;
    },
  } as unknown as DesktopBrowsers;

  const api = apiFor({ kind: 'chat' });
  // Nothing listens on port 1, so the Chrome open fails without reaching a real browser.
  const chrome = { chromeEndpoint: 'http://127.0.0.1:1' };
  const { panes } = relayedPanesFixture();
  const resolver = resolverFor(desktopBrowsers, panes, async () => chrome, vault);
  const first = await resolver(api, BACKGROUND_CONTEXT);

  expect(first.chromeEndpoint).toBe('http://127.0.0.1:9333');
  await expect(first.owned?.open('https://example.com/')).rejects.toThrow(
    "The browser pane didn't appear, and the Chrome at http://127.0.0.1:1 set in Settings isn't answering.",
  );
  expect((await resolver(api, BACKGROUND_CONTEXT)).chromeEndpoint).toBe('http://127.0.0.1:9333');

  // Without Chrome there's nothing to fall back to, so the agent hears what to do.
  const desktopOnly = resolverFor(desktopBrowsers, panes, async () => ({}), vault);
  const scope = await desktopOnly(api, BACKGROUND_CONTEXT);

  await expect(scope.owned?.open('https://example.com/')).rejects.toBe(missing);
  expect((await desktopOnly(api, BACKGROUND_CONTEXT)).chromeEndpoint).toBe('http://127.0.0.1:9333');
});

const noWindow = {
  available: () => false,
  endpoint: 'http://127.0.0.1:9333',
  get: () => undefined,
} as unknown as DesktopBrowsers;

// A general chat's scope, which has no project to take a workspace from.
const scopeFor = (
  desktopBrowsers: DesktopBrowsers,
  relayedPanes: RelayedPanes,
  settings: Parameters<typeof resolveBrowserScope>[2],
) =>
  resolverFor(
    desktopBrowsers,
    relayedPanes,
    settings,
    vault,
  )(apiFor({ kind: 'chat' }), BACKGROUND_CONTEXT);

test("this instance's own window comes first, then a linked computer's pane, then Chrome", async () => {
  const { panes, calls } = relayedPanesFixture();
  const chrome = async () => ({ chromeEndpoint: 'http://127.0.0.1:9222' });
  const ownWindow = { ...noWindow, available: () => true } as unknown as DesktopBrowsers;

  panes.connect(MAC);

  const own = await scopeFor(ownWindow, panes, chrome);

  expect(own.chromeEndpoint).toBe('http://127.0.0.1:9333');
  expect(own.relay).toBeUndefined();

  const relayed = await scopeFor(noWindow, panes, chrome);

  expect(relayed.chromeEndpoint).toBeUndefined();
  expect(relayed.relay?.host).toEqual({ url: MAC, name: 'Mac' });
  await relayed.relay?.run('list', {});
  expect(calls.at(-1)?.body).toEqual({ conversation: 'conversation-1' });

  const { panes: unconnected } = relayedPanesFixture();

  expect((await scopeFor(noWindow, unconnected, chrome)).chromeEndpoint).toBe(
    'http://127.0.0.1:9222',
  );
  await expect(scopeFor(noWindow, unconnected, async () => ({}))).rejects.toThrow(
    'No browser is available.',
  );
});

test("a chat with a pane on another computer stays there even once this instance's window opens", async () => {
  const { panes, signals } = relayedPanesFixture(() => ({ browser: paneBrowser(), screen: 'T1' }));
  const ownWindow = { ...noWindow, available: () => true } as unknown as DesktopBrowsers;
  const settings = async () => ({});

  panes.connect(MAC);

  const scope = await scopeFor(noWindow, panes, settings);

  expect(await scope.relay?.open('https://example.com/')).toBe('T1');
  // The link waits as long as the open's contract says, with no deadline of this instance's own.
  expect(signals).toEqual([undefined]);
  expect((await scopeFor(ownWindow, panes, settings)).relay?.host.name).toBe('Mac');
});

test("a linked computer's pane that never appears falls back to Chrome as this one's does", async () => {
  const { panes } = relayedPanesFixture(() => {
    throw new PaneRefusedError({ code: 'pane-missing' });
  });

  const api = apiFor({ kind: 'chat' });

  panes.connect(MAC);

  // Nothing listens on port 1, so the Chrome open fails without reaching a real browser.
  const resolver = resolverFor(
    noWindow,
    panes,
    async () => ({ chromeEndpoint: 'http://127.0.0.1:1' }),
    vault,
  );

  await expect(
    (await resolver(api, BACKGROUND_CONTEXT)).relay?.open('https://example.com/'),
  ).rejects.toThrow(
    "The browser pane didn't appear, and the Chrome at http://127.0.0.1:1 set in Settings isn't answering.",
  );
  expect((await resolver(api, BACKGROUND_CONTEXT)).relay?.host.url).toBe(MAC);

  const paneOnly = resolverFor(noWindow, panes, async () => ({}), vault);

  await expect(
    (await paneOnly(api, BACKGROUND_CONTEXT)).relay?.open('https://example.com/'),
  ).rejects.toBeInstanceOf(PaneMissing);
});

test('a chat whose pane never appeared on the other computer stays in Chrome until it has a pane there', async () => {
  const missing = { current: true };

  const { panes } = relayedPanesFixture(() => {
    if (missing.current) throw new PaneRefusedError({ code: 'pane-missing' });

    return { browser: paneBrowser(), screen: 'T1' };
  });

  const chrome = fakeChrome();
  const { api } = fakeApi();

  const resolver = resolverFor(
    noWindow,
    panes,
    async () => ({ chromeEndpoint: chrome.endpoint }),
    vault,
  );

  panes.connect(MAC);

  const page = await (await resolver(api, BACKGROUND_CONTEXT)).relay?.open('https://example.com/');

  expect(page).toBeDefined();
  expect(chrome.state.targets.has(page ?? '')).toBe(true);

  const inChrome = await resolver(api, BACKGROUND_CONTEXT);

  expect(inChrome.chromeEndpoint).toBe(chrome.endpoint);
  expect(inChrome.relay).toBeUndefined();

  // The globe ignores the Chrome the tools fell back to, so the owner opens the pane with it, and
  // the chat's tools go back to the pane.
  missing.current = false;
  await createChatPanes(noWindow, panes).open('1');
  expect((await resolver(api, BACKGROUND_CONTEXT)).relay?.host.url).toBe(MAC);
});
