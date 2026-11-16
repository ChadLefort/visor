import { expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';

import type { Vault } from '@/server/vault/bitwarden';
import { ItemDoc } from '@/server/workflow/documents';

import { type DesktopBrowsers, PaneMissing } from './desktop';
import { resolveBrowserScope } from './scope';

const vault = {} as Vault;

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
  const resolver = resolveBrowserScope(desktopBrowsers, async () => chrome, vault);
  const first = await resolver(api, BACKGROUND_CONTEXT);

  expect(first.chromeEndpoint).toBe('http://127.0.0.1:9333');
  await expect(first.owned?.open(api, 'https://example.com/', BACKGROUND_CONTEXT)).rejects.toThrow(
    "The browser pane didn't appear, and the Chrome at http://127.0.0.1:1 set in Settings isn't answering.",
  );
  expect((await resolver(api, BACKGROUND_CONTEXT)).chromeEndpoint).toBe('http://127.0.0.1:9333');

  // Without Chrome there's nothing to fall back to, so the agent hears what to do.
  const desktopOnly = resolveBrowserScope(desktopBrowsers, async () => ({}), vault);
  const scope = await desktopOnly(api, BACKGROUND_CONTEXT);

  await expect(scope.owned?.open(api, 'https://example.com/', BACKGROUND_CONTEXT)).rejects.toBe(
    missing,
  );
  expect((await desktopOnly(api, BACKGROUND_CONTEXT)).chromeEndpoint).toBe('http://127.0.0.1:9333');
});
