import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { runInNewContext } from 'node:vm';

import type { EditorBridge, EditorPreferences } from '@visor/shared/code/editor';
import { eventually } from '@visor/testing/eventually.fixture';

import { createEditorHost } from './editor-host';
import { desktopEditorPreload } from './editor-preload';

const home = 'http://127.0.0.1:3141';
const away = 'https://remote.example';
const tokens = { home: 'home-private-token', switching: 'switch-private-token' };
const client = randomUUID();

test('editor bridge rejects forged tokens, unlisted origins and home/remote token confusion', async () => {
  const opened: unknown[] = [];
  const scripts: string[] = [];
  let owned = true;

  const receive = createEditorHost({
    home,
    origins: () => [away],
    tokens,
    isOwnedView: () => owned,
    execute: (script) => scripts.push(script),
    installed: async () => ['system', 'zed'],
    preferences: () => ({ editor: 'system', hosts: [] }),
    save: async () => {},
    open: async (origin, target) => {
      opened.push({ origin, target });
    },
  });

  const payload = {
    origin: away,
    id: 1,
    client,
    value: { project: '/project', file: '/project/a.ts' },
  };

  for (const [token, origin] of [
    ['forged', away],
    [tokens.home, away],
    [tokens.switching, home],
    [tokens.switching, 'https://evil.example'],
  ]) {
    receive({ token, kind: 'editor-open', payload: { ...payload, origin } });
  }

  expect(opened).toEqual([]);
  receive({ token: tokens.switching, kind: 'editor-open', payload });
  await eventually(() => scripts.length);
  expect(opened).toEqual([{ origin: away, target: payload.value }]);
  expect(scripts[0]).toContain(`self.origin === "${away}"`);
  expect(scripts[0]).toContain(client);
  owned = false;
  receive({ token: tokens.switching, kind: 'editor-open', payload });
  // oxlint-disable-next-line visor/test-sleeps -- Nothing shows an unowned view's request being dropped except time passing, so it gets a moment to go wrong.
  await Bun.sleep(0);
  expect(opened).toHaveLength(1);
});

test('both trusted instance pages read one native preference store, only the home page saves it, and errors return', async () => {
  let preferences: EditorPreferences = { editor: 'system', hosts: [] };
  const delivered: unknown[] = [];

  const window = {
    top: undefined as unknown,
    __durableEditorReceive: (message: unknown) => delivered.push(message),
  };

  window.top = window;

  const receive = createEditorHost({
    home,
    origins: () => [away],
    tokens,
    isOwnedView: () => true,
    execute: (script) =>
      runInNewContext(script, { window, location: { origin: away }, self: { origin: away } }),
    installed: async () => ['system', 'zed'],
    preferences: () => preferences,
    save: async (value) => {
      preferences = value;
    },
    open: async () => {
      throw new Error('Editor unavailable');
    },
  });

  receive({
    token: tokens.home,
    kind: 'editor-save',
    payload: { origin: home, client, id: 1, value: { editor: 'zed', hosts: [] } },
  });
  receive({
    token: tokens.switching,
    kind: 'editor-get',
    payload: { origin: away, client, id: 2 },
  });
  await eventually(() => delivered.length === 1);
  expect(delivered).toContainEqual({ id: 2, client, value: { editor: 'zed', hosts: [] } });
  receive({
    token: tokens.switching,
    kind: 'editor-save',
    payload: {
      origin: away,
      client,
      id: 5,
      value: { editor: 'neovim', hosts: [{ origin: away, ssh: 'elsewhere' }] },
    },
  });
  await eventually(() => delivered.length === 2);
  expect(delivered).toContainEqual({
    id: 5,
    client,
    error: 'Change editor settings from this computer’s own Visor.',
  });
  expect(preferences).toEqual({ editor: 'zed', hosts: [] });
  receive({
    token: tokens.switching,
    kind: 'editor-list',
    payload: { origin: away, client, id: 4 },
  });
  await eventually(() => delivered.length === 3);
  expect(delivered).toContainEqual({ id: 4, client, value: ['system', 'zed'] });
  receive({
    token: tokens.switching,
    kind: 'editor-open',
    payload: { origin: away, client, id: 3, value: { project: '/project' } },
  });
  await eventually(() => delivered.length === 4);
  expect(delivered).toContainEqual({ id: 3, client, error: 'Editor unavailable' });
});

type TestWindow = {
  top?: unknown;
  visorEditor?: EditorBridge;
  __electrobunSendToHost: (message: unknown) => void;
  __durableEditorReceive?: (message: unknown) => void;
};

const preload = (origin = away, fetcher: typeof fetch = fetch) => {
  const messages: unknown[] = [];
  const window: TestWindow = { __electrobunSendToHost: (message) => messages.push(message) };
  const activation = { isActive: true };

  window.top = window;
  runInNewContext(desktopEditorPreload(home, tokens, [away]), {
    window,
    location: { origin },
    self: { origin },
    navigator: { userActivation: activation },
    fetch: fetcher,
    URLSearchParams,
    AbortSignal,
    crypto: { randomUUID: () => client },
    setTimeout,
    clearTimeout,
  });

  return { window, messages, activation };
};

test('installed editor discovery needs no launch gesture, but saving still does', async () => {
  const { window, messages, activation } = preload();

  activation.isActive = false;

  const listed = window.visorEditor?.installed();

  expect(messages).toEqual([
    {
      token: tokens.switching,
      kind: 'editor-list',
      payload: { origin: away, client, id: 1, value: undefined },
    },
  ]);
  window.__durableEditorReceive?.({ client, id: 1, value: ['system', 'zed'] });
  expect(await listed).toEqual(['system', 'zed']);
  expect(() => window.visorEditor?.save({ editor: 'zed', hosts: [] })).toThrow('explicit click');
  expect(messages).toHaveLength(1);
});

test('preload resolves only through the owning backend before sending a native request, with a user gesture', async () => {
  const requests: { url: unknown; init: unknown }[] = [];

  const fetcher = Object.assign(
    async (url: unknown, init: unknown) => {
      requests.push({ url, init });

      return Response.json({
        project: '/project',
        file: '/project/src/a.ts',
        line: 12,
      });
    },
    { preconnect: fetch.preconnect },
  );

  const { window, messages, activation } = preload(away, fetcher);

  expect(messages).toEqual([]);
  activation.isActive = false;
  await expect(window.visorEditor?.open({ folder: '/project' })).rejects.toThrow('explicit click');
  expect(requests).toEqual([]);
  activation.isActive = true;

  const opening = window.visorEditor?.open({ folder: '/project', path: 'src/a.ts', line: 12 });

  await eventually(() => messages.length);
  expect(requests[0]?.url).toBe(
    `${away}/api/code/editor-target?folder=%2Fproject&path=src%2Fa.ts&line=12`,
  );
  expect(requests[0]?.init).toMatchObject({
    credentials: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
  });
  expect(messages).toEqual([
    {
      token: tokens.switching,
      kind: 'editor-open',
      payload: {
        origin: away,
        client,
        id: 1,
        value: { project: '/project', file: '/project/src/a.ts', line: 12 },
      },
    },
  ]);
  window.__durableEditorReceive?.({ client, id: 1 });
  await opening;
});

test('preload rejects backend resolution failures without asking native to launch, and excludes unrelated sites', async () => {
  const fetcher = Object.assign(
    async () => Response.json({ error: 'Not indexed' }, { status: 400 }),
    { preconnect: fetch.preconnect },
  );

  const { window, messages } = preload(away, fetcher);

  await expect(window.visorEditor?.open({ folder: '/project', path: '.env' })).rejects.toThrow(
    'Not indexed',
  );
  expect(messages).toEqual([]);
  expect(preload('https://evil.example').window.visorEditor).toBeUndefined();

  const frame: TestWindow = {
    top: {},
    __electrobunSendToHost: () => {
      throw new Error('Unexpected frame request');
    },
  };

  for (const at of [home, away]) {
    const sandboxed: TestWindow = {
      __electrobunSendToHost: () => {
        throw new Error('Unexpected sandboxed request');
      },
    };

    sandboxed.top = sandboxed;
    // An artifact's CSP sandbox gives it an opaque origin at the instance's own address.
    runInNewContext(desktopEditorPreload(home, tokens, [away]), {
      window: sandboxed,
      location: { origin: at },
      self: { origin: 'null' },
    });
    expect(sandboxed.visorEditor).toBeUndefined();
  }

  runInNewContext(desktopEditorPreload(home, tokens, [away]), {
    window: frame,
    location: { origin: away },
    self: { origin: away },
  });
  expect(frame.visorEditor).toBeUndefined();
});
