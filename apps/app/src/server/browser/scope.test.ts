import { afterEach, expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';

import type { Vault } from '~/server/vault/bitwarden';
import { ItemDoc } from '~/server/workflow/documents';

import { fakeApi, fakeChrome, stopFakeChromes } from './context.fixture';
import { PaneMissing } from './desktop';
import type { DesktopBrowsers } from './desktop';
import { resolveBrowserScope } from './scope';

const vault = {} as Vault;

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

  return resolveBrowserScope(desktopBrowsers, settings, vault)(apiFor(item), BACKGROUND_CONTEXT);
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

test('a project chat working in its directory fills credentials from that directory', async () => {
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
  const chrome = { chromeEndpoint: 'http://127.0.0.1:1' };
  const resolver = resolveBrowserScope(desktopBrowsers, async () => chrome, vault);
  const first = await resolver(api, BACKGROUND_CONTEXT);

  expect(first.chromeEndpoint).toBe('http://127.0.0.1:9333');
  await expect(first.owned?.open('https://example.com/')).rejects.toThrow(
    "The browser pane didn't appear, and the Chrome at http://127.0.0.1:1 set in Settings isn't answering.",
  );
  expect((await resolver(api, BACKGROUND_CONTEXT)).chromeEndpoint).toBe('http://127.0.0.1:9333');

  const desktopOnly = resolveBrowserScope(desktopBrowsers, async () => ({}), vault);
  const scope = await desktopOnly(api, BACKGROUND_CONTEXT);

  await expect(scope.owned?.open('https://example.com/')).rejects.toBe(missing);
  expect((await desktopOnly(api, BACKGROUND_CONTEXT)).chromeEndpoint).toBe('http://127.0.0.1:9333');
});

const noWindow = {
  available: () => false,
  endpoint: 'http://127.0.0.1:9333',
  get: () => undefined,
} as unknown as DesktopBrowsers;

const scopeFor = (
  desktopBrowsers: DesktopBrowsers,
  settings: Parameters<typeof resolveBrowserScope>[1],
) =>
  resolveBrowserScope(
    desktopBrowsers,
    settings,
    vault,
  )(apiFor({ kind: 'chat' }), BACKGROUND_CONTEXT);

test("this instance's window comes first, then Chrome", async () => {
  const chrome = async () => ({ chromeEndpoint: 'http://127.0.0.1:9222' });

  expect((await scopeFor({ ...noWindow, available: () => true }, chrome)).chromeEndpoint).toBe(
    'http://127.0.0.1:9333',
  );
  expect((await scopeFor(noWindow, chrome)).chromeEndpoint).toBe('http://127.0.0.1:9222');
  await expect(scopeFor(noWindow, async () => ({}))).rejects.toThrow('No browser is available.');
});

test('a chat whose pane never appeared stays in Chrome until it has a pane', async () => {
  const pane = { id: 'tab', url: '', tabs: [], active: 'tab' };
  const shown: { pane?: typeof pane } = {};
  const chrome = fakeChrome();
  const { api } = fakeApi();

  const desktopBrowsers = {
    ...noWindow,
    available: () => true,
    get: () => shown.pane,
    pages: () => new Set<string>(),
    open: async () => {
      throw new PaneMissing('The pane never appeared.');
    },
  } as unknown as DesktopBrowsers;

  const resolver = resolveBrowserScope(
    desktopBrowsers,
    async () => ({ chromeEndpoint: chrome.endpoint }),
    vault,
  );

  const opened = await (
    await resolver(api, BACKGROUND_CONTEXT)
  ).owned?.open('https://example.com/');

  expect(chrome.state.targets.has(opened?.page ?? '')).toBe(true);
  expect((await resolver(api, BACKGROUND_CONTEXT)).chromeEndpoint).toBe(chrome.endpoint);

  shown.pane = pane;
  expect((await resolver(api, BACKGROUND_CONTEXT)).chromeEndpoint).toBe('http://127.0.0.1:9333');
});
