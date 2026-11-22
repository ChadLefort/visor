import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi, ToolRegistration } from '@earendil-works/pi-durable';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';
import type { PaneRefusal } from '@visor/shared/browser-pane-refusal';

import { createChatPanes } from '@/server/browser/panes';
import { BrowserRefusal } from '@/server/browser/refusal';
import { resolveBrowserScope } from '@/server/browser/scope';
import { createBrowserTools } from '@/server/browser/tools';
import type { DeviceScreens } from '@/server/devices/screens';
import { PaneRefusedError } from '@/server/link/pane';
import type { Vault } from '@/server/vault/bitwarden';
import { ItemDoc } from '@/server/workflow/documents';

import { MAC, paneBrowser, type PaneCall, relayedPanesFixture } from './link.fixture';

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';

// What the agent hears for an address on the pane's computer, whichever side turns it down.
const ADDRESS =
  "The pane on the other computer opens only web addresses, never that computer's files or loopback, so nothing happened.";

const cleanup: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  for (const clean of cleanup.splice(0)) await clean();
});

const fakeDevices = () => {
  const asked: unknown[] = [];

  const devices = {
    list: async () => [
      {
        screen: 'device:SIM-1',
        kind: 'device' as const,
        name: 'iPhone',
        platform: 'ios' as const,
        version: 'iOS 27.0',
        booted: true,
      },
    ],
    screenshot: async () => Buffer.from(PNG, 'base64'),
    type: async (screen: string, text: string) => void asked.push({ type: screen, text }),
  } as unknown as DeviceScreens;

  return { asked, devices: () => devices };
};

// A chat with no window of its own, whose pane is on the Mac.
const relayedTools = (answer: (call: PaneCall) => unknown) => {
  const { panes, calls } = relayedPanesFixture(answer);
  const { asked, devices } = fakeDevices();

  panes.connect(MAC);

  const relay = panes.forChat('7', { url: MAC, name: 'Mac' });

  const tools = createBrowserTools({}, async () => ({ relay, relayed: true }), [], devices);

  return { tools, calls, asked };
};

const invoke = (tools: ToolRegistration[], name: string, args: object, api = {}) => {
  const tool = tools.find((item) => item.name === name);

  if (!tool) throw new Error('Missing test tool.');

  return tool.execute(args, api as ToolExecutionApi, BACKGROUND_CONTEXT);
};

const textOf = (result: { output?: readonly { type: string; text?: string }[] }) =>
  result.output?.flatMap((item) => (item.type === 'text' ? [item.text ?? ''] : [])).join('\n') ??
  '';

test('credentials are never filled in a pane on another computer, and nothing is sent', async () => {
  const { tools, calls } = relayedTools(() => ({}));

  for (const name of ['screen_fill_credential', 'screen_fill_login'])
    await expect(
      invoke(tools, name, { screen: 'page:T1', node: 'e1', key: 'PASSWORD' }),
    ).rejects.toThrow("This chat's browser is the pane on Mac");

  expect(calls).toEqual([]);
});

test("this machine's devices stay here, and pages go to the pane's computer", async () => {
  const { tools, calls, asked } = relayedTools((call) =>
    call.operation === 'list'
      ? { pages: [{ screen: 'T1', url: 'https://example.com/a?token=secret' }] }
      : { text: 'clicked accessible node' },
  );

  await invoke(tools, 'screen_type', { screen: 'device:SIM-1', text: 'hello' });
  expect(textOf(await invoke(tools, 'screen_screenshot', { screen: 'device:SIM-1' }))).toContain(
    '1 by 1 pixels',
  );
  expect(asked).toEqual([{ type: 'device:SIM-1', text: 'hello' }]);
  expect(calls).toEqual([]);

  const listed = JSON.parse(textOf(await invoke(tools, 'screen_list', {}))) as {
    screen: string;
    url?: string;
  }[];

  expect(listed.map((item) => item.screen)).toEqual(['page:T1', 'device:SIM-1']);
  expect(listed[0]?.url).not.toContain('secret');

  expect(textOf(await invoke(tools, 'screen_click', { screen: 'page:T1', node: 'e4' }))).toBe(
    'clicked accessible node',
  );
  expect(calls.at(-1)).toEqual({
    url: MAC,
    operation: 'click',
    body: { conversation: '7', screen: 'T1', node: 'e4' },
  });
});

test("an address on this computer is refused before it's sent", async () => {
  const { tools, calls } = relayedTools(() => ({ text: 'navigated' }));

  for (const url of ['file:///etc/hosts', 'http://127.0.0.1:3141/']) {
    const refused = invoke(tools, 'screen_navigate', { screen: 'page:T1', url });

    await expect(refused).rejects.toBeInstanceOf(BrowserRefusal);
    await expect(refused).rejects.toMatchObject({
      message: ADDRESS,
      refusal: { code: 'refused', reason: 'address' },
    });
  }

  expect(calls).toEqual([]);
});

test("the agent hears the pane's refusal in Visor's words", async () => {
  const { tools } = relayedTools(() => {
    throw new PaneRefusedError({ code: 'off' });
  });

  await expect(invoke(tools, 'screen_snapshot', { screen: 'page:T1' })).rejects.toThrow(
    "Let linked instances use this computer's browser pane in that computer's Settings",
  );
});

test('each refusal the computer names reaches the agent in its own words', async () => {
  let refusal: PaneRefusal = { code: 'failed' };

  const { tools } = relayedTools(() => {
    throw new PaneRefusedError(refusal);
  });

  const cases: [PaneRefusal, string, string][] = [
    [
      { code: 'not-found' },
      'screen_snapshot',
      "That screen isn't one of this chat's pages on Mac. List the screens again with screen_list.",
    ],
    [
      { code: 'pane-missing' },
      'screen_snapshot',
      "The browser pane on the other computer didn't appear. Open this chat in that computer's Visor window, or set a Chrome endpoint.",
    ],
    [
      { code: 'failed' },
      'screen_snapshot',
      "The browser pane on Mac couldn't do that. Try again, or take a fresh screen_snapshot.",
    ],
    [{ code: 'refused', reason: 'address' }, 'screen_snapshot', ADDRESS],
    [
      { code: 'refused', reason: 'stale' },
      'screen_snapshot',
      'That element number is from an older snapshot of the page, so nothing happened.',
    ],
    [
      { code: 'refused', reason: 'too-large' },
      'screen_snapshot',
      'The page is too large to snapshot',
    ],
    [{ code: 'refused', reason: 'too-large' }, 'screen_screenshot', 'The screenshot is too large'],
    [
      { code: 'refused', reason: 'secret' },
      'screen_snapshot',
      'That is a password or credential field, which screen_type never fills.',
    ],
  ];

  for (const [named, tool, message] of cases) {
    refusal = named;

    await expect(invoke(tools, tool, { screen: 'page:T1' })).rejects.toThrow(message);
  }
});

test('a screenshot from the other computer is saved here, at the size it came', async () => {
  const home = await mkdtemp(join(tmpdir(), 'visor-relay-shots-'));

  cleanup.push(() => rm(home, { recursive: true, force: true }));

  const { tools } = relayedTools(() => ({
    image: PNG,
    mimeType: 'image/png',
    width: 1,
    height: 1,
  }));

  const api = {
    env: new NodeExecutionEnv({ cwd: home }),
    snapshot: async () => ({ item: {} }),
  };

  const result = await invoke(
    tools,
    'screen_screenshot',
    { screen: 'page:T1', path: 'mac.png' },
    api,
  );

  expect(textOf(result)).toContain('at the size shown, since the pane is on Mac');
  expect((await readFile(join(home, 'mac.png'))).toString('base64')).toBe(PNG);
});

test('a JPEG the other computer fell back to is shown as one', async () => {
  const jpeg = Buffer.from(await new Bun.Image(Buffer.from(PNG, 'base64')).jpeg().bytes()).toString(
    'base64',
  );

  const { tools } = relayedTools(() => ({
    image: jpeg,
    mimeType: 'image/jpeg',
    width: 1,
    height: 1,
  }));

  const result = await invoke(tools, 'screen_screenshot', { screen: 'page:T1' });

  expect(result.isError).toBeUndefined();
  expect(result.output?.[0]).toMatchObject({ type: 'image', mimeType: 'image/jpeg' });
});

test("a JPEG past the PNG's size bound is turned down before it's decoded", async () => {
  const png = Buffer.from(PNG, 'base64');

  const jpegOf = async (width: number) =>
    Buffer.from(await new Bun.Image(png).resize(width, 1).jpeg().bytes()).toString('base64');

  for (const [width, shown] of [
    [16384, true],
    [16385, false],
  ] as const) {
    const image = await jpegOf(width);
    const { tools } = relayedTools(() => ({ image, mimeType: 'image/jpeg', width, height: 1 }));
    const result = await invoke(tools, 'screen_screenshot', { screen: 'page:T1' });

    expect(result.isError).toBe(shown ? undefined : true);
  }
});

// Every argument any of the tools takes, naming a page of the chat's.
const PAGE_ARGS = {
  screen: 'page:T1',
  node: 'e1',
  key: 'ADMIN_PASSWORD',
  url: 'https://example.com/',
  text: 'hello',
  login: 'L1',
  field: 'password',
  name: 'Example',
  username: 'glados',
  search: 'example',
  button: 'home',
  x: 1,
  y: 1,
  fromX: 1,
  fromY: 1,
  toX: 2,
  toY: 2,
};

test("no tool of a chat whose pane is on another computer reaches this computer's pages or Chrome", async () => {
  const touched: string[] = [];
  let chromeAsked = 0;

  const chrome = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () => {
      chromeAsked += 1;

      return Response.json({});
    },
  });

  cleanup.push(async () => chrome.stop(true));

  const desktopBrowsers = new Proxy(
    {},
    {
      get: (_target, name) => {
        if (name === 'available') return () => false;

        if (name === 'endpoint') return 'http://127.0.0.1:9333';

        return () => void touched.push(`desktop.${String(name)}`);
      },
    },
  ) as Parameters<typeof resolveBrowserScope>[0];

  const vault = {
    logins: async () => [{ id: 'L1', name: 'Example', sites: ['example.com'] }],
    secret: async () => {
      touched.push('vault.secret');

      return 'hunter2';
    },
    saveLogin: async () => {
      touched.push('vault.saveLogin');

      return { id: 'L2', password: 'hunter2' };
    },
  } as unknown as Vault;

  const { panes, calls } = relayedPanesFixture((call) => {
    if (call.operation === 'list')
      return { pages: [{ screen: 'T1', url: 'https://example.com/' }] };

    if (call.operation === 'open') return { browser: paneBrowser(), screen: 'T1' };

    if (call.operation === 'screenshot')
      return { image: PNG, mimeType: 'image/png', width: 1, height: 1 };

    return { text: 'done' };
  });

  panes.connect(MAC);

  const resolver = resolveBrowserScope(
    desktopBrowsers,
    createChatPanes(desktopBrowsers, panes),
    async () => ({ chromeEndpoint: `http://127.0.0.1:${chrome.port}` }),
    vault,
  );

  const tools = createBrowserTools({}, resolver, [], fakeDevices().devices);

  // A general chat lists its vault's logins, which reads nothing of a page; a project chat has none.
  for (const [item, local] of [
    [{ kind: 'chat' }, ['vault_logins']],
    [{ kind: 'chat', sourceRepo: '/repo' }, []],
  ] as const) {
    const api = {
      conversationId: 'conversation-1',
      snapshot: async (doc: unknown) => (doc === ItemDoc ? { item } : undefined),
    };

    const ranHere: string[] = [];

    for (const tool of tools) {
      const before = calls.length;

      const ran = await invoke(tools, tool.name, PAGE_ARGS, api).then(
        () => true,
        () => false,
      );

      if (ran && calls.length === before) ranHere.push(tool.name);
    }

    expect(ranHere).toEqual([...local]);
  }

  expect(calls.every((call) => call.url === MAC)).toBe(true);
  expect(touched).toEqual([]);
  expect(chromeAsked).toBe(0);
});
