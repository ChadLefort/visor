import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi, ToolRegistration } from '@earendil-works/pi-durable';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';
import { toolActions } from '@visor/shared/tools/tool-catalog';

import { createChatPanes } from '~/server/browser/panes';
import { BrowserRefusal } from '~/server/browser/refusal';
import { resolveBrowserScope } from '~/server/browser/scope';
import { createBrowserTools } from '~/server/browser/tools';
import type { DeviceScreens } from '~/server/devices/screens';
import { createConfinement } from '~/server/files/confinement';
import { PaneRefusedError } from '~/server/link/pane';
import type { Vault } from '~/server/vault/bitwarden';
import { ItemDoc } from '~/server/workflow/documents';

import { MAC, paneBrowser, PNG, relayedPanesFixture } from './link.fixture';
import type { PaneCall } from './link.fixture';
import type { PaneRefusal } from './pane-refusal';

const ADDRESS =
  "The pane on the other computer opens only web addresses, not that computer's files or its loopback addresses, so nothing happened.";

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

const relayedTools = (answer: (call: PaneCall) => unknown) => {
  const { panes, calls } = relayedPanesFixture(answer);
  const { asked, devices } = fakeDevices();

  panes.connect(MAC);

  const relay = panes.forChat('7', { url: MAC, name: 'Mac' });

  const tools = createBrowserTools(
    async () => ({ relay, relayed: true }),
    createConfinement('/memory'),
    devices,
  );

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

  for (const [name, args] of [
    ['screen', { action: 'fill_credential', key: 'PASSWORD' }],
    ['vault', { action: 'fill_login', login: 'L1', field: 'password' }],
    ['vault', { action: 'save_login', name: 'Example' }],
  ] as const) {
    await expect(invoke(tools, name, { screen: 'page:T1', node: 'e1', ...args })).rejects.toThrow(
      "This chat's browser is the pane on Mac",
    );
  }

  expect(calls).toEqual([]);
});

test("this machine's devices stay here, and pages go to the pane's computer", async () => {
  const { tools, calls, asked } = relayedTools((call) =>
    call.operation === 'list'
      ? { pages: [{ screen: 'T1', url: 'https://example.com/a?token=secret' }] }
      : { text: 'clicked accessible node' },
  );

  await invoke(tools, 'screen', { action: 'type', screen: 'device:SIM-1', text: 'hello' });
  expect(
    textOf(await invoke(tools, 'screen', { action: 'screenshot', screen: 'device:SIM-1' })),
  ).toContain('1 by 1 pixels');
  expect(asked).toEqual([{ type: 'device:SIM-1', text: 'hello' }]);
  expect(calls).toEqual([]);

  const listed = JSON.parse(textOf(await invoke(tools, 'screen', { action: 'list' }))) as {
    screen: string;
    url?: string;
  }[];

  expect(listed.map((item) => item.screen)).toEqual(['page:T1', 'device:SIM-1']);
  expect(listed[0]?.url).not.toContain('secret');

  expect(
    textOf(await invoke(tools, 'screen', { action: 'click', screen: 'page:T1', node: 'e4' })),
  ).toBe('clicked accessible node');
  expect(calls.at(-1)).toEqual({
    url: MAC,
    operation: 'click',
    body: { conversation: '7', screen: 'T1', node: 'e4', report: true },
  });
});

test("an address on this computer is refused before it's sent", async () => {
  const { tools, calls } = relayedTools(() => ({ text: 'navigated' }));

  for (const url of ['file:///etc/hosts', 'http://127.0.0.1:3141/']) {
    const refused = invoke(tools, 'screen', { action: 'navigate', screen: 'page:T1', url });

    await expect(refused).rejects.toBeInstanceOf(BrowserRefusal);
    await expect(refused).rejects.toMatchObject({
      message: ADDRESS,
      refusal: { code: 'refused', reason: 'address' },
    });
  }

  expect(calls).toEqual([]);
});

test('each refusal the computer names reaches the agent in its own words', async () => {
  let refusal: PaneRefusal = { code: 'failed' };

  const { tools } = relayedTools(() => {
    throw new PaneRefusedError(refusal);
  });

  const cases: [PaneRefusal, 'snapshot' | 'screenshot', string][] = [
    [
      { code: 'off' },
      'snapshot',
      "Visor on Mac doesn't let linked instances use its browser pane. Ask the owner to turn that on in Settings, Browser on Mac.",
    ],
    [
      { code: 'not-found' },
      'snapshot',
      "That screen isn't one of this chat's pages on Mac. List the screens again with the list action.",
    ],
    [
      { code: 'pane-missing' },
      'snapshot',
      "The browser pane on the other computer didn't appear. Open this chat in that computer's Visor window, or set a Chrome debugging address in Settings, Browser.",
    ],
    [
      { code: 'failed' },
      'snapshot',
      "The browser pane on Mac couldn't do that. Try again, or take a fresh snapshot.",
    ],
    [{ code: 'refused', reason: 'address' }, 'snapshot', ADDRESS],
    [
      { code: 'refused', reason: 'stale' },
      'snapshot',
      'That number is from a page this tab has since left, so nothing happened.',
    ],
    [{ code: 'refused', reason: 'too-large' }, 'snapshot', 'The page is too large to snapshot'],
    [{ code: 'refused', reason: 'too-large' }, 'screenshot', 'The screenshot is too large'],
    [
      { code: 'refused', reason: 'secret' },
      'snapshot',
      'That is a password or credential field, which type and press never fill.',
    ],
  ];

  for (const [named, tool, message] of cases) {
    refusal = named;

    await expect(invoke(tools, 'screen', { action: tool, screen: 'page:T1' })).rejects.toThrow(
      message,
    );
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
    'screen',
    { action: 'screenshot', screen: 'page:T1', path: 'mac.png' },
    api,
  );

  expect(textOf(result)).toContain("It's the size shown, not full size, since the pane is on Mac");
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

  const result = await invoke(tools, 'screen', { action: 'screenshot', screen: 'page:T1' });

  expect(result.isError).toBeUndefined();
  expect(result.output?.[0]).toMatchObject({ type: 'image', mimeType: 'image/jpeg' });

  const home = await mkdtemp(join(tmpdir(), 'visor-relay-shots-'));

  cleanup.push(() => rm(home, { recursive: true, force: true }));

  const api = { env: new NodeExecutionEnv({ cwd: home }), snapshot: async () => ({ item: {} }) };

  const saved = await invoke(
    tools,
    'screen',
    { action: 'screenshot', screen: 'page:T1', path: 'mac.png' },
    api,
  );

  expect(textOf(saved)).toMatch(/^Saved the screenshot to \S*mac\.png as a JPEG\./);
});

test("a JPEG past the PNG's size bound is turned down before it's decoded", async () => {
  const png = Buffer.from(PNG, 'base64');

  const jpegOf = async (width: number) =>
    Buffer.from(await new Bun.Image(png).resize(width, 1).jpeg().bytes()).toString('base64');

  for (const [width, shown] of [
    [16_384, true],
    [16_385, false],
  ] as const) {
    const image = await jpegOf(width);
    const { tools } = relayedTools(() => ({ image, mimeType: 'image/jpeg', width, height: 1 }));
    const result = await invoke(tools, 'screen', { action: 'screenshot', screen: 'page:T1' });

    expect(result.isError).toBe(shown ? undefined : true);
  }
});

const PAGE = { screen: 'page:T1' };

const ACTION_ARGS: Record<string, Record<string, object>> = {
  screen: {
    list: {},
    snapshot: PAGE,
    screenshot: PAGE,
    open: { url: 'https://example.com/' },
    navigate: { ...PAGE, url: 'https://example.com/' },
    click: { ...PAGE, node: 'e1' },
    type: { ...PAGE, node: 'e1', text: 'hello' },
    swipe: { ...PAGE, fromX: 1, fromY: 1, toX: 2, toY: 2 },
    choose: { ...PAGE, node: 'e1', text: 'Medium' },
    press: { ...PAGE, keys: 'Enter' },
    hover: { ...PAGE, node: 'e1' },
    boot: PAGE,
    fill_credential: { ...PAGE, node: 'e1', key: 'ADMIN_PASSWORD' },
  },
  vault: {
    logins: { search: 'example' },
    fill_login: { ...PAGE, node: 'e1', login: 'L1', field: 'password' },
    save_login: { ...PAGE, node: 'e1', name: 'Example', username: 'glados' },
  },
};

const DEVICES_ONLY = 'That screen is a browser page, and this action works on devices.';

const NO_CREDENTIALS =
  "This chat's browser is the pane on Mac, and Visor never fills credentials on another computer. Close that pane, or ask the owner to sign in there.";

const REFUSED_EVERYWHERE = {
  'screen swipe': DEVICES_ONLY,
  'screen boot': DEVICES_ONLY,
  'screen fill_credential': NO_CREDENTIALS,
  'vault fill_login': NO_CREDENTIALS,
  'vault save_login': NO_CREDENTIALS,
};

const everyCall = (tools: ToolRegistration[]) =>
  tools.flatMap(({ name }) =>
    toolActions(name).map((action): [string, string, object] => {
      const args = ACTION_ARGS[name]?.[action];

      if (!args) throw new Error(`No test arguments for ${name} ${action}.`);

      return [`${name} ${action}`, name, { action, ...args }];
    }),
  );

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
    if (call.operation === 'list') {
      return { pages: [{ screen: 'T1', url: 'https://example.com/' }] };
    }

    if (call.operation === 'open') return { browser: paneBrowser(), screen: 'T1' };

    if (call.operation === 'screenshot') {
      return { image: PNG, mimeType: 'image/png', width: 1, height: 1 };
    }

    return { text: 'done' };
  });

  panes.connect(MAC);

  const resolver = resolveBrowserScope(
    desktopBrowsers,
    createChatPanes(desktopBrowsers, panes),
    async () => ({ chromeEndpoint: `http://127.0.0.1:${chrome.port}` }),
    vault,
  );

  const tools = createBrowserTools(resolver, createConfinement('/memory'), fakeDevices().devices);

  for (const [item, local, refusedHere] of [
    [{ kind: 'chat' }, ['vault logins'], {}],
    [
      { kind: 'chat', sourceRepo: '/repo' },
      [],
      {
        'vault logins':
          'Vault logins only work in chats without a project, once Vaultwarden is set up under Connectors.',
      },
    ],
  ] as const) {
    const api = {
      conversationId: 'conversation-1',
      snapshot: async (doc: unknown) => (doc === ItemDoc ? { item } : undefined),
    };

    const ranHere: string[] = [];
    const refused: Record<string, string> = {};

    for (const [label, name, args] of everyCall(tools)) {
      const before = calls.length;

      const ran = await invoke(tools, name, args, api).then(
        () => true,
        (error: unknown) => {
          refused[label] = error instanceof Error ? error.message : String(error);

          return false;
        },
      );

      if (ran && calls.length === before) ranHere.push(label);
    }

    expect(ranHere).toEqual([...local]);
    expect(refused).toEqual({ ...REFUSED_EVERYWHERE, ...refusedHere });
  }

  expect(calls.every((call) => call.url === MAC)).toBe(true);
  expect(touched).toEqual([]);
  expect(chromeAsked).toBe(0);
});
