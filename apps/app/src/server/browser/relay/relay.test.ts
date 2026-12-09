import { afterEach, expect, mock, spyOn, test } from 'bun:test';

import type { Context } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import { eventually } from '@visor/testing/eventually.fixture';

import { createApiHandler } from '~/server/api/api';
import { createLocalFixture } from '~/server/auth/local.fixture';
import { fakeChrome, stopFakeChromes } from '~/server/browser/context.fixture';
import { createDesktopBrowsers } from '~/server/browser/desktop';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { savedLinks } from '~/server/link/link-state.fixture';
import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createSettingsRepository } from '~/server/settings/repository';

import { CAKE, MAC } from './link.fixture';
import type { PaneSeen } from './pane-check';
import { fakePane } from './pane.fixture';

const SITE = 'https://example.com/form';

const LINKS = savedLinks([
  { url: MAC, name: 'Mac' },
  { url: CAKE, name: 'Cake' },
]);

const cleanups: (() => unknown)[] = [];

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
      message.role === 'toolResult' &&
      message.toolName === 'screen' &&
      !message.isError &&
      said(message).startsWith('{'),
  );

  return opened && (JSON.parse(said(opened)) as { screen: string }).screen;
};

const agent = (context: Context) => {
  if (!declaresTools(context)) return fauxAssistantMessage('Pane');

  const { messages } = context;
  const asked = messages.findLastIndex((message) => message.role === 'user');
  const steps = said(messages[asked]).match(/\b(?:open|snapshot|click)\b/g) ?? [];

  if (!messages.some((message) => toolName(message) === 'tool_search')) {
    return call('tool_search', { query: 'screen tools' });
  }

  const done = messages
    .slice(asked + 1)
    .filter((message) => message.role === 'toolResult' && message.toolName !== 'tool_search');

  const next = steps[done.length];
  const screen = openedScreen(messages);

  if (next === 'open') return call('screen', { action: next, url: SITE });

  if (!screen) return fauxAssistantMessage('Done.');

  if (next === 'snapshot') return call('screen', { action: next, screen });

  if (next === 'click') return call('screen', { action: next, screen, node: 'e1' });

  return fauxAssistantMessage('Done.');
};

type Pane = ReturnType<typeof fakePane>;

const realFetch = fetch;
const peers = new Map<string, (request: Request) => Promise<Response>>();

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
            signal: init?.signal ?? null,
          }),
        );
      },
      { preconnect: fetch.preconnect },
    ),
  );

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
    settings: {
      ...current.settings,
      ...change,
      instanceName: LINKS.group.members.find((member) => member.url === self)?.name,
    },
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
      link: LINKS.row(self),
    }),
    jiraReader: async () => [],
    desktopBrowsers: createDesktopBrowsers(desktop(config.origin)),
  });

  cleanups.push(() => app.close());

  return { app, config, auth: local.auth, owner: local.owner };
};

const setup = async ({ on = true, chrome = false }: { on?: boolean; chrome?: boolean } = {}) => {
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
        signal: request.signal,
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
    () => 'http://127.0.0.1:1',
  );

  const release = cake.app.browser.connectWindow({ paneHost: MAC });

  cleanups.push(() => release?.());

  const startChat = async (steps: string) =>
    (await cake.app.chats.createChat({ content: steps, mode: 'folder' }, cake.owner)).key;

  return { mac: mac.app, cake: cake.app, pane, chrome: chromes[0]?.state, startChat };
};

const resultText = (text: string) =>
  (JSON.parse(text) as { text?: string }[]).map((block) => block.text ?? '').join('\n');

const transcript = async (app: Application, key: string) =>
  (await app.conversations.snapshot(key)).messages.flatMap((message) =>
    message.role === 'tool' && message.toolPhase === 'result' && message.toolName === 'screen'
      ? [{ error: message.error === true, text: resultText(message.text) }]
      : [],
  );

const boardBrowser = async (app: Application, key: string) =>
  (await app.dashboard()).chats?.find((chat) => chat.key === key)?.browser;

const showPane = async (app: Application, pane: Pane, key: string) => {
  const browser = await eventually(() => boardBrowser(app, key), {
    message: "Cake's board never showed the pane.",
  });

  return pane.mount(browser.active, browser.partition ?? null);
};

test("Cake's chat drives the Mac's pane with its own tools, until the Mac removes Cake", async () => {
  const { mac, cake, pane, startChat } = await setup();
  const before = Date.now();
  const key = await startChat('open snapshot click');
  const view = await showPane(cake, pane, key);

  await settleChat(cake, key);

  expect(await transcript(cake, key)).toEqual([
    { error: false, text: expect.stringContaining(`page:${view.id}`) },
    { error: false, text: expect.stringContaining('button "Save" [e1]') },
    { error: false, text: expect.stringContaining('clicked') },
  ]);
  expect(view.url).toBe(SITE);
  expect(pane.checks).toEqual([view.id]);

  const shown = await boardBrowser(cake, key);

  expect(shown).toMatchObject({ partition: view.partition, host: { name: 'Mac' } });
  expect(shown?.driven).toBeGreaterThanOrEqual(before);

  await mac.link.remove({ url: CAKE });

  const sent = pane.commands.length;

  await cake.conversations.message(key, 'open snapshot click', 'followUp', 'request-2');
  await settleChat(cake, key);

  const refused = expect.stringContaining("The browser pane on Mac couldn't do that.");

  expect((await transcript(cake, key)).slice(3)).toEqual([
    { error: true, text: refused },
    { error: true, text: refused },
    { error: true, text: refused },
  ]);

  expect(cake.link.view()).toMatchObject({
    linked: true,
    members: expect.arrayContaining([expect.objectContaining({ url: MAC })]),
  });
  expect(pane.commands).toHaveLength(sent);
});

test("with the Mac's setting off, the agent hears to turn it on there", async () => {
  const { cake, pane, startChat } = await setup({ on: false });
  const key = await startChat('open');

  await settleChat(cake, key);

  expect(await transcript(cake, key)).toEqual([
    {
      error: true,
      text: expect.stringContaining('Ask the owner to turn that on in Settings, Browser on Mac.'),
    },
  ]);
  expect(pane.commands).toEqual([]);
});

test("with the Mac's pane turned down, the page opens in Cake's configured Chrome", async () => {
  const { cake, pane, chrome, startChat } = await setup({ chrome: true });
  const key = await startChat('open');

  const browser = await eventually(() => boardBrowser(cake, key), {
    message: "Cake's board never showed the pane.",
  });

  const view = pane.mount(browser.active, null);

  await settleChat(cake, key);

  const [opened] = await transcript(cake, key);

  expect(opened).toMatchObject({ error: false });
  expect(opened?.text).toContain(SITE);
  expect(chrome?.targets.size).toBe(1);
  expect(pane.checks).toEqual([view.id]);
  expect(view.url).toBe('about:blank');
});
