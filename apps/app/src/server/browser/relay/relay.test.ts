import { afterEach, expect, mock, spyOn, test } from 'bun:test';

import type { Context } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';
import type { PaneSeen } from '@visor/shared/browser-pane-check';
import type { SettingsValues } from '@visor/shared/settings';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';
import { eventually } from '@visor/testing/eventually.fixture';

import { createApiHandler } from '@/server/api';
import { hashKey } from '@/server/auth/key-hash';
import { createLocalFixture } from '@/server/auth/local.fixture';
import { fakeChrome, stopFakeChromes } from '@/server/browser/context.fixture';
import { createDesktopBrowsers } from '@/server/browser/desktop';
import { createMemorySecretRows } from '@/server/database/secret-rows';
import { newKey } from '@/server/link/config';
import type { Application } from '@/server/runtime/application';
import {
  createFixtureModels,
  openFixtureApplication,
  settleChat,
} from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';
import { createSettingsRepository } from '@/server/settings/repository';

import { CAKE, fakePane, MAC } from './pane.fixture';

const SITE = 'https://example.com/form';
const KEYS: Record<string, string> = { [MAC]: newKey(), [CAKE]: newKey() };

// The Mac leads, so it can remove Cake.
const GROUP = {
  master: MAC,
  members: [
    { url: MAC, name: 'Mac', keyHash: hashKey(KEYS[MAC] ?? '') },
    { url: CAKE, name: 'Cake', keyHash: hashKey(KEYS[CAKE] ?? '') },
  ],
  at: 1,
};

const cleanups: (() => Promise<unknown> | unknown)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();

  await stopFakeChromes();
  peers.clear();
  mock.restore();
});

type Message = Context['messages'][number];

const said = (message: Message | undefined) => {
  const content = message && 'content' in message ? message.content : undefined;

  if (typeof content === 'string') return content;

  return (content ?? []).flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n');
};

const toolName = (message: Message) => (message.role === 'toolResult' ? message.toolName : '');

// Pi Durable declares tools in system messages, and titling a chat declares none.
const declaresTools = ({ messages }: Context) =>
  messages.some((message) => message.role === 'system' && (message.toolsAdded ?? []).length > 0);

const call = (name: string, args: Record<string, string>) =>
  fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });

const openedScreen = (messages: Message[]) => {
  const opened = messages.findLast(
    (message) =>
      message.role === 'toolResult' && message.toolName === 'screen_open' && !message.isError,
  );

  return opened && (JSON.parse(said(opened)) as { screen: string }).screen;
};

/**
 * Loads the screen tools once, then calls the ones the owner's message names, in order, on the
 * page the chat opened last.
 */
const agent = (context: Context) => {
  if (!declaresTools(context)) return fauxAssistantMessage('Pane');

  const { messages } = context;
  const asked = messages.findLastIndex((message) => message.role === 'user');
  const steps = said(messages[asked]).match(/screen_\w+/g) ?? [];

  if (!messages.some((message) => toolName(message) === 'tool_search'))
    return call('tool_search', { query: 'screen tools' });

  const done = messages
    .slice(asked + 1)
    .filter((message) => message.role === 'toolResult' && message.toolName !== 'tool_search');

  const next = steps[done.length];
  const screen = openedScreen(messages);

  if (next === 'screen_open') return call(next, { url: SITE });

  if (!screen) return fauxAssistantMessage('Done.');

  if (next === 'screen_snapshot') return call(next, { screen });

  if (next === 'screen_click') return call(next, { screen, node: 'e1' });

  return fauxAssistantMessage('Done.');
};

type Pane = ReturnType<typeof fakePane>;

const realFetch = fetch;
const peers = new Map<string, (request: Request) => Promise<Response>>();

// Link calls go to the instance at that address; loopback reaches the fake CDP and Chrome.
const routePeers = () =>
  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input instanceof Request ? input.url : String(input);

        if (new URL(url).hostname === '127.0.0.1') return realFetch(input, init);

        const base = [...peers.keys()].find((origin) => url.startsWith(origin));
        const answer = base && peers.get(base);

        if (!answer) throw new TypeError('That instance is offline.');

        return answer(
          new Request(url, {
            method: init?.method ?? 'POST',
            headers: init?.headers,
            body: init?.body,
          }),
        );
      },
      { preconnect: fetch.preconnect },
    ),
  );

// Each instance's desktop browsers are told where its CEF is once its origin is known.
const openInstance = async (
  self: string,
  change: Partial<SettingsValues>,
  desktop: (origin: string) => string,
) => {
  const local = await createLocalFixture();

  cleanups.push(local.close);

  const settings = await createSettingsRepository(local.store);
  const current = await settings.read();

  await settings.update({
    revision: current.revision,
    settings: { ...current.settings, ...change },
  });

  const config = {
    ...loadConfig({ PUBLIC_ORIGIN: local.origin }),
    jiraProjects: { PROJ: [local.root] },
    database: local.database,
  };

  const { options, faux } = createFixtureModels();

  faux.setResponses(Array.from({ length: 100 }, () => agent));

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
    owner: local.owner,
    settings,
    secrets: createMemorySecretRows({
      link: { self, key: KEYS[self] ?? '', group: GROUP, shared: {}, invites: [] },
    }),
    jiraReader: async () => [],
    desktopBrowsers: createDesktopBrowsers(desktop(config.origin)),
  });

  cleanups.push(() => app.close());

  return { app, config, auth: local.auth, owner: local.owner };
};

/**
 * The Mac, with its window's CEF and desktop host faked, answering at its link address; and Cake,
 * whose page is open in the Mac's window, with a chat. Cake has no window of its own, and nothing
 * serves its address, so it never hears the Mac remove it.
 */
const setup = async ({ on = true, chrome = false } = {}) => {
  routePeers();

  let seen = (_report: PaneSeen) => {};
  const panes: Pane[] = [];

  // The host watches for checks at the Mac's own origin, not its link address.
  const mac = await openInstance(MAC, { linkedBrowserPane: on }, (origin) => {
    const made = fakePane(origin, (report) => seen(report));

    cleanups.push(made.stop);
    panes.push(made);

    return made.endpoint;
  });

  const [pane] = panes;

  if (!pane) throw new Error("The Mac's pane never started.");

  seen = mac.app.lentPanes.seen;

  const api = createApiHandler(mac.app, mac.config, mac.auth);

  cleanups.push(api.close);
  peers.set(MAC, (request) =>
    api.fetch(
      new Request(request.url.replace(MAC, mac.config.origin), {
        method: request.method,
        headers: { ...Object.fromEntries(request.headers), host: new URL(mac.config.origin).host },
        body: request.body,
        duplex: 'half',
      } as RequestInit),
    ),
  );

  const chromes = chrome ? [fakeChrome()] : [];

  const cake = await openInstance(
    CAKE,
    {
      disabledTools: [TOOL_NAMES.codemode],
      ...(chromes[0] ? { chromeEndpoint: chromes[0].endpoint } : {}),
    },
    // Nothing listens here, so Cake never reaches a real pane.
    () => 'http://127.0.0.1:1',
  );

  // The Mac's window shows Cake's page, whose dashboard stream names the Mac.
  const release = cake.app.browser.connectWindow({ paneHost: MAC });

  cleanups.push(() => release?.());

  const startChat = async (steps: string) =>
    (await cake.app.chats.createChat({ content: steps, mode: 'folder' }, cake.owner)).key;

  return { mac: mac.app, cake: cake.app, pane, chrome: chromes[0]?.state, startChat };
};

// A tool result's text blocks, which the chat keeps as JSON.
const resultText = (text: string) =>
  (JSON.parse(text) as { text?: string }[]).map((block) => block.text ?? '').join('\n');

const transcript = async (app: Application, key: string) =>
  (await app.conversations.snapshot(key)).messages.flatMap((message) =>
    message.role === 'tool' &&
    message.toolPhase === 'result' &&
    message.toolName?.startsWith('screen_')
      ? [{ tool: message.toolName, error: message.error === true, text: resultText(message.text) }]
      : [],
  );

const boardBrowser = async (app: Application, key: string) =>
  (await app.dashboard()).chats?.find((chat) => chat.key === key)?.browser;

/**
 * What the Mac's window does once Cake's board shows the chat's pane: makes a view for its tab, in
 * the partition the board names unless a test makes it in another.
 */
const showPane = async (app: Application, pane: Pane, key: string, partition?: string) => {
  const browser = await eventually(() => boardBrowser(app, key), {
    message: "Cake's board never showed the pane.",
  });

  return pane.mount(browser.active ?? browser.id, partition ?? browser.partition ?? null);
};

test("Cake's chat drives the Mac's pane with its own tools, until the Mac removes Cake", async () => {
  const { mac, cake, pane, startChat } = await setup();
  const before = Date.now();
  const key = await startChat('screen_open screen_snapshot screen_click');
  const view = await showPane(cake, pane, key);

  await settleChat(cake, key);

  expect(await transcript(cake, key)).toEqual([
    { tool: 'screen_open', error: false, text: expect.stringContaining(`page:${view.id}`) },
    { tool: 'screen_snapshot', error: false, text: expect.stringContaining('button "Save" [e1]') },
    { tool: 'screen_click', error: false, text: expect.stringContaining('clicked') },
  ]);
  expect(view.url).toBe(SITE);
  expect(pane.checks).toEqual([view.id]);

  // The run reaches the board as a new stamp, with the pane's partition and the Mac's name.
  const shown = await boardBrowser(cake, key);

  expect(shown).toMatchObject({ partition: view.partition, host: { name: 'Mac' } });
  expect(shown?.driven).toBeGreaterThanOrEqual(before);

  await mac.link.remove({ url: CAKE });

  const sent = pane.commands.length;

  await cake.conversations.message(
    key,
    'screen_open screen_snapshot screen_click',
    'followUp',
    'request-2',
  );
  await settleChat(cake, key);

  const refused = expect.stringContaining("The browser pane on Mac couldn't do that.");

  expect((await transcript(cake, key)).slice(3)).toEqual([
    { tool: 'screen_open', error: true, text: refused },
    { tool: 'screen_snapshot', error: true, text: refused },
    { tool: 'screen_click', error: true, text: refused },
  ]);

  // Cake never heard it was removed, so it still asks, and the Mac turns down every operation.
  expect(cake.link.view()).toMatchObject({
    linked: true,
    members: expect.arrayContaining([expect.objectContaining({ url: MAC })]),
  });

  const conversation = String(await cake.conversations.conversationId(key));
  const page = { conversation, screen: view.id };

  const asks = [
    cake.link.paneRequest(MAC, 'open', { conversation }),
    cake.link.paneRequest(MAC, 'state', { conversations: [conversation] }),
    cake.link.paneRequest(MAC, 'tab', { conversation, action: 'select', tab: 'tab' }),
    cake.link.paneRequest(MAC, 'close', { conversation }),
    cake.link.paneRequest(MAC, 'list', { conversation }),
    cake.link.paneRequest(MAC, 'navigate', { ...page, url: SITE }),
    cake.link.paneRequest(MAC, 'snapshot', page),
    cake.link.paneRequest(MAC, 'screenshot', page),
    cake.link.paneRequest(MAC, 'click', { ...page, node: 'e1' }),
    cake.link.paneRequest(MAC, 'type', { ...page, node: 'e1', text: 'x' }),
  ];

  await Promise.all(
    asks.map((ask) => expect(ask).rejects.toMatchObject({ refusal: { code: 'failed' } })),
  );
  expect(pane.commands).toHaveLength(sent);
});

test("with the Mac's setting off, the agent hears to turn it on there", async () => {
  const { cake, pane, startChat } = await setup({ on: false });
  const key = await startChat('screen_open');

  await settleChat(cake, key);

  expect(await transcript(cake, key)).toEqual([
    {
      tool: 'screen_open',
      error: true,
      text: expect.stringContaining(
        "turn on Let linked instances use this computer's browser pane in that computer's Settings",
      ),
    },
  ]);
  expect(pane.commands).toEqual([]);
});

test("with no pane in the Mac's window, the page opens in Cake's configured Chrome", async () => {
  const { cake, pane, chrome, startChat } = await setup({ chrome: true });
  const key = await startChat('screen_open');

  await settleChat(cake, key);

  const [opened] = await transcript(cake, key);

  expect(opened).toMatchObject({ tool: 'screen_open', error: false });
  expect(opened?.text).toContain(SITE);
  expect(chrome?.targets.size).toBe(1);
  expect(pane.commands).toEqual([]);
});

test("a view in one of the Mac's own partitions, titled with Cake's marker, is never driven", async () => {
  const { cake, pane, startChat } = await setup();
  const key = await startChat('screen_open');
  const view = await showPane(cake, pane, key, 'persist:visor-_general');

  await settleChat(cake, key);

  expect(await transcript(cake, key)).toEqual([
    { tool: 'screen_open', error: true, text: expect.stringContaining("didn't appear") },
  ]);
  expect(pane.checks).toEqual([view.id]);
  expect(pane.commands.map(({ view: target, method }) => [target, method])).toEqual([
    [view.id, 'Page.navigate'],
  ]);
  expect(view.url).toBe('about:blank');
});
