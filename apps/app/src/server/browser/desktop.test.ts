import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { runInNewContext } from 'node:vm';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi, ToolRegistration } from '@earendil-works/pi-durable';
import { desktopBrowserMarker } from '@visor/shared/browser/browser-marker';
import { eventually } from '@visor/testing/eventually.fixture';

import { noDeviceScreens } from '~/server/devices/screens.fixture';
import { createConfinement } from '~/server/files/confinement';
import { captureLogs } from '~/server/logging/logging.fixture';

import type { CdpConnect } from './cdp';
import { createDesktopBrowsers } from './desktop';
import { evaluated } from './page-answers.fixture';
import { createBrowserTools } from './tools';

const site = 'http://127.0.0.1:43210';
const servers: { stop: (force?: boolean) => unknown }[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.stop(true);
});

const { lines: logged, logAt } = captureLogs();

beforeEach(async () => {
  logged.length = 0;
  await logAt('debug');
});

type CefPage = { id: string; title: string; url: string; faviconUrl?: string };

const cefPageList = (
  pages: CefPage[],
  pending: (CefPage & { polls: number })[],
  port: number | undefined,
) => {
  for (const page of pending.splice(0)) {
    if (page.polls-- > 0) pending.push(page);
    else pages.push(page);
  }

  return Response.json(
    pages.map((page) => ({
      ...page,
      type: 'page',
      webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/${page.id}`,
    })),
  );
};

type FakePage = {
  url: string | undefined;
  children: string[];
  opaque: boolean;
  expression?: string;
};

const answerFrom = ({ url, opaque, expression }: FakePage) => {
  if (expression === 'self.origin') {
    return { value: opaque ? 'null' : URL.parse(url ?? '')?.origin };
  }

  const answer = evaluated(expression);

  return { value: answer === true ? '{"status":"done"}' : answer };
};

const cefResults = (page: FakePage): Record<string, unknown> => ({
  'Page.navigate': { frameId: 'frame' },
  'Page.getFrameTree': {
    frameTree: {
      frame: { id: 'frame', loaderId: 'load', url: page.url },
      childFrames: page.children.map((url, index) => ({ frame: { id: `child-${index}`, url } })),
    },
  },
  'Page.createIsolatedWorld': { executionContextId: 3 },
  'Runtime.evaluate': { result: answerFrom(page) },
  'Accessibility.getFullAXTree': {
    nodes: [{ nodeId: '1', role: { value: 'button' }, name: { value: 'Save' } }],
  },
});

const frameResults = (url: string): Record<string, unknown> => ({
  'Page.getFrameTree': { frameTree: { frame: { id: 'auth-frame', url } } },
  'Page.createIsolatedWorld': { executionContextId: 7 },
  'Runtime.evaluate': { result: { type: 'string', value: '{"status":"done"}' } },
});

const fakeCef = ({
  frames = [],
  children = [],
  port = 0,
}: { frames?: string[]; children?: string[]; port?: number } = {}) => {
  let delay = 0;
  let commit = 0;
  let refuse = false;
  let holdList: Promise<void> | undefined;
  const opaque = new Set<string>();
  const pages: CefPage[] = [];
  const pending: (CefPage & { polls: number })[] = [];
  const commands: { target: string; method: string; sessionId?: string }[] = [];
  const expressions: string[] = [];

  const server = Bun.serve<{ target: string }>({
    hostname: '127.0.0.1',
    port,
    fetch: async (request, bun) => {
      const url = new URL(request.url);
      const target = /^\/devtools\/page\/([\w-]+)$/.exec(url.pathname)?.[1];

      if (target && bun.upgrade(request, { data: { target } })) return;

      if (url.pathname === '/icon.svg') {
        return new Response('<svg xmlns="http://www.w3.org/2000/svg"/>', {
          headers: { 'content-type': 'image/svg+xml' },
        });
      }

      await holdList;

      return cefPageList(pages, pending, bun.port);
    },
    websocket: {
      message: async (socket, raw) => {
        const message = JSON.parse(String(raw));

        // oxlint-disable-next-line visor/test-sleeps -- the fake Chrome answers late over a real socket, as a busy one does
        if (delay) await Bun.sleep(delay);

        const page = pages.find((item) => item.id === socket.data.target);

        const { sessionId } = message;

        commands.push({
          target: socket.data.target,
          method: message.method,
          ...(sessionId ? { sessionId } : {}),
        });

        if (message.method === 'Runtime.evaluate') expressions.push(message.params.expression);

        if (message.method === 'Target.setAutoAttach') {
          frames.forEach((url, index) =>
            socket.send(
              JSON.stringify({
                method: 'Target.attachedToTarget',
                params: { sessionId: `frame-${index}`, targetInfo: { type: 'iframe', url } },
              }),
            ),
          );
        }

        if (sessionId) {
          const frame = frames[Number(sessionId.slice('frame-'.length))] ?? '';

          socket.send(
            JSON.stringify({
              id: message.id,
              sessionId,
              result: frameResults(frame)[message.method],
            }),
          );

          return;
        }

        if (page && message.method === 'Page.navigate') {
          page.url = message.params.url;
          page.title = 'Fixture';
          page.faviconUrl = `http://127.0.0.1:${server.port}/icon.svg`;

          // oxlint-disable-next-line visor/test-sleeps -- the fake Chrome commits a navigation late over a real socket
          if (commit) await Bun.sleep(commit);

          if (refuse) {
            socket.send(
              JSON.stringify({ id: message.id, result: { errorText: 'net::ERR_FAILED' } }),
            );

            return;
          }
        }

        const results = cefResults({
          url: page?.url,
          children,
          opaque: opaque.has(page?.url ?? ''),
          expression: message.params?.expression,
        });

        if (message.method === 'Page.setLifecycleEventsEnabled') {
          socket.send(
            JSON.stringify({
              method: 'Page.lifecycleEvent',
              params: { name: 'networkIdle', loaderId: 'load' },
            }),
          );
        }

        socket.send(JSON.stringify({ id: message.id, result: results[message.method] ?? {} }));
      },
    },
  });

  servers.push(server);

  return {
    endpoint: `http://127.0.0.1:${server.port}`,
    commands,
    expressions,
    opaque,
    slow: (ms: number) => {
      delay = ms;
    },
    slowCommit: (ms: number) => {
      commit = ms;
    },
    holdLists: () => {
      const { promise, resolve } = Promise.withResolvers<void>();

      holdList = promise;

      return resolve;
    },
    refuseNavigation: (value: boolean) => {
      refuse = value;
    },
    goBackToStart: (id: string) => {
      const page = pages.find((item) => item.id === `target-${id}`);

      if (page) {
        Object.assign(page, {
          title: desktopBrowserMarker(id),
          url: 'views://internal/index.html',
          faviconUrl: undefined,
        });
      }
    },
    mount: (id: string) =>
      pending.push({
        id: `target-${id}`,
        title: desktopBrowserMarker(id),
        url: 'about:blank',
        polls: 2,
      }),
  };
};

const published = async (browsers: ReturnType<typeof createDesktopBrowsers>, owner: string) =>
  (await eventually(() => browsers.get(owner))).id;

const api = {} as ToolExecutionApi;

const invoke = async (tools: ToolRegistration[], name: string, args: Record<string, unknown>) => {
  const tool = tools.find((item) => item.name === name);

  if (!tool) throw new Error(`Missing ${name}.`);

  const result = await tool.execute(args, api, BACKGROUND_CONTEXT);
  const item = result.output?.[0];

  if (item?.type !== 'text') return undefined;

  return ['open', 'list'].includes(String(args.action)) ? JSON.parse(item.text) : item.text;
};

const desktopTools = (browsers: ReturnType<typeof createDesktopBrowsers>, owner: string) =>
  createBrowserTools(
    async () => ({
      chromeEndpoint: browsers.endpoint,
      workspace: '/tmp/workspace',
      owned: {
        list: async () => browsers.pages(owner),
        open: async (url, signal) => ({
          page: await browsers.open(owner, url, signal ?? AbortSignal.timeout(5000)),
        }),
      },
    }),
    createConfinement('/memory'),
    noDeviceScreens,
  );

test('open finds the desktop pane by its marker and the other tools drive that page', async () => {
  const cef = fakeCef();
  const browsers = createDesktopBrowsers(cef.endpoint);
  const tools = desktopTools(browsers, 'item-a');

  const opening = invoke(tools, 'screen', { action: 'open', url: `${site}/login` });

  cef.mount(await published(browsers, 'item-a'));

  const opened = await opening;
  const target = `target-${browsers.get('item-a')?.id}`;

  expect(opened.screen).toBe(`page:${target}`);
  expect(browsers.get('item-a')?.url).toBe(`${site}/login`);
  expect(await invoke(tools, 'screen', { action: 'list' })).toEqual([
    { screen: `page:${target}`, kind: 'page', url: `${site}/login` },
  ]);

  const snapshot = await invoke(tools, 'screen', { action: 'snapshot', screen: target });

  expect(snapshot).toBe(`${site}/login\n- button "Save"`);
  expect(cef.commands.every((command) => command.target === target)).toBe(true);

  expect((await invoke(tools, 'screen', { action: 'open', url: `${site}/home` })).screen).toBe(
    `page:${target}`,
  );
});

test('open waits for a browser that starts only once its first pane appears', async () => {
  const reserved = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() });
  const port = reserved.port;

  await reserved.stop(true);

  const browsers = createDesktopBrowsers(`http://127.0.0.1:${port}`);
  const tools = desktopTools(browsers, 'item-a');

  const opening = invoke(tools, 'screen', { action: 'open', url: `${site}/login` });
  const id = await published(browsers, 'item-a');

  fakeCef({ port }).mount(id);

  expect((await opening).screen).toBe(`page:target-${browsers.get('item-a')?.id}`);
});

test('a pane that never appears leaves no browser behind, though a refresh came while it was awaited', async () => {
  const cef = fakeCef();
  const browsers = createDesktopBrowsers(cef.endpoint);
  const opening = browsers.open('item-a', `${site}/login`, AbortSignal.timeout(500));

  await published(browsers, 'item-a');
  await browsers.refresh(AbortSignal.timeout(400));
  await expect(opening).rejects.toThrow();
  expect(browsers.get('item-a')).toBeUndefined();
});

test('open waits for a page whose server is slow to start responding', async () => {
  const cef = fakeCef();
  const browsers = createDesktopBrowsers(cef.endpoint);
  const tools = desktopTools(browsers, 'item-a');

  const blank = browsers.open('item-a', undefined, AbortSignal.timeout(5000));

  cef.mount(await published(browsers, 'item-a'));

  const target = `page:${await blank}`;

  // Past the 2 s a quick DevTools command gets, as a dev server compiling on its first request.
  cef.slowCommit(2500);

  const opening = invoke(tools, 'screen', { action: 'open', url: `${site}/login` });

  await eventually(() => cef.commands.some((command) => command.method === 'Page.navigate'));
  expect(browsers.get('item-a')?.url).toBe(`${site}/login`);
  expect(await invoke(tools, 'screen', { action: 'list' })).toEqual([
    { screen: target, kind: 'page', url: `${site}/login` },
  ]);
  expect((await opening).screen).toBe(target);
}, 10_000);

test('a navigation that fails leaves the pane listed, so the agent can try again', async () => {
  const cef = fakeCef();
  const browsers = createDesktopBrowsers(cef.endpoint);
  const tools = desktopTools(browsers, 'item-a');

  cef.refuseNavigation(true);

  const opening = invoke(tools, 'screen', { action: 'open', url: `${site}/login?token=secret` });

  cef.mount(await published(browsers, 'item-a'));
  await expect(opening).rejects.toThrow(
    `The page at ${site}/login couldn't load (net::ERR_FAILED).`,
  );

  const target = `target-${browsers.get('item-a')?.id}`;

  expect(await invoke(tools, 'screen', { action: 'list' })).toEqual([
    { screen: `page:${target}`, kind: 'page', url: `${site}/login` },
  ]);

  const warning = logged.find((line) => line.includes('navigating the browser pane'));

  expect(warning).toMatch(/failed after \d+ ms/);
  expect(logged.join('\n')).not.toContain('secret');

  cef.refuseNavigation(false);
  expect(
    await invoke(tools, 'screen', { action: 'navigate', screen: target, url: `${site}/home` }),
  ).toBe(`loaded ${site}/home`);
});

test('each ticket owns its own desktop browser and stopping one leaves the other', async () => {
  const cef = fakeCef();
  const browsers = createDesktopBrowsers(cef.endpoint);
  const signal = AbortSignal.timeout(5000);

  for (const owner of ['item-a', 'item-b']) {
    const opening = browsers.open(owner, `${site}/${owner}`, signal);

    cef.mount(await published(browsers, owner));
    await opening;
  }

  const other = desktopTools(browsers, 'item-b');

  await expect(
    invoke(other, 'screen', { action: 'snapshot', screen: `target-${browsers.get('item-a')?.id}` }),
  ).rejects.toThrow('Browser page not found.');

  browsers.stop('item-a');
  expect(browsers.get('item-a')).toBeUndefined();
  expect(browsers.pages('item-a').size).toBe(0);
  expect(browsers.get('item-b')?.url).toBe(`${site}/item-b`);
});

const resetHistory = async (connect: CdpConnect | undefined, signal: AbortSignal) => {
  const cdp = await connect!(signal);

  await cdp.send('Page.resetNavigationHistory');
  cdp.close();
};

test('tabs join the browser, the open one takes tools and opens, and closing the last ends it', async () => {
  const cef = fakeCef();
  const browsers = createDesktopBrowsers(cef.endpoint);
  const signal = AbortSignal.timeout(5000);
  const opening = browsers.open('item-a', `${site}/first`, signal);

  const id = await published(browsers, 'item-a');

  cef.mount(id);
  await opening;

  const second = `${id}-0a1b2c3d`;
  const adding = browsers.changeTab('item-a', { action: 'add', tab: second }, signal);

  cef.mount(second);
  await adding;

  expect(cef.commands.filter((command) => command.target === `target-${second}`)).toEqual([
    { target: `target-${second}`, method: 'Page.resetNavigationHistory' },
  ]);
  expect(browsers.get('item-a')).toMatchObject({ active: second, tabs: [{ id }, { id: second }] });
  expect(browsers.pages('item-a')).toEqual(new Set([`target-${id}`, `target-${second}`]));
  await resetHistory(await browsers.target('item-a', signal), signal);
  expect(cef.commands.at(-1)?.target).toBe(`target-${second}`);
  await resetHistory(await browsers.target('item-a', signal, id), signal);
  expect(cef.commands.at(-1)?.target).toBe(`target-${id}`);
  expect(await browsers.target('item-a', signal, 'not-a-tab')).toBeUndefined();

  expect(await browsers.open('item-a', `${site}/second`, signal)).toBe(`target-${second}`);

  await expect(
    browsers.changeTab('item-a', { action: 'select', tab: 'not-a-tab' }, signal),
  ).rejects.toThrow('That tab is not part of this browser.');

  await browsers.changeTab('item-a', { action: 'close', tab: second }, signal);
  expect(browsers.get('item-a')).toMatchObject({ active: id, tabs: [{ id }] });

  await browsers.changeTab('item-a', { action: 'close', tab: id }, signal);
  expect(browsers.get('item-a')).toBeUndefined();
});

test('an open while the browser is too busy to list its pages keeps the tabs it has', async () => {
  const cef = fakeCef();
  const browsers = createDesktopBrowsers(cef.endpoint);
  const signal = AbortSignal.timeout(10_000);
  const opening = browsers.open('item-a', `${site}/first`, signal);
  const id = await published(browsers, 'item-a');

  cef.mount(id);
  await opening;

  const second = `${id}-0a1b2c3d`;
  const adding = browsers.changeTab('item-a', { action: 'add', tab: second }, signal);

  cef.mount(second);
  await adding;

  const release = cef.holdLists();
  const busy = browsers.open('item-a', `${site}/second`, AbortSignal.timeout(4000));

  await expect(busy).rejects.toThrow("isn't answering");
  expect(browsers.get('item-a')).toMatchObject({
    id,
    active: second,
    tabs: [{ id }, { id: second }],
  });

  release();
  expect(await browsers.open('item-a', `${site}/second`, signal)).toBe(`target-${second}`);
}, 10_000);

test('a tab carries its page’s icon, and only icons the browser reported are fetched', async () => {
  const cef = fakeCef();
  const browsers = createDesktopBrowsers(cef.endpoint);
  const signal = AbortSignal.timeout(5000);
  const opening = browsers.open('item-a', `${cef.endpoint}/first`, signal);

  cef.mount(await published(browsers, 'item-a'));
  await opening;
  await browsers.refresh(signal);

  const icon = `${cef.endpoint}/icon.svg`;

  expect(browsers.get('item-a')?.tabs).toMatchObject([{ title: 'Fixture', favicon: icon }]);
  expect(await browsers.favicon(icon, signal)).toMatchObject({ type: 'image/svg+xml' });
  expect(await browsers.favicon(`${cef.endpoint}/other.svg`, signal)).toBeUndefined();
});

test('a tab gone back past its first page has no address, for the new tab page to show', async () => {
  const cef = fakeCef();
  const browsers = createDesktopBrowsers(cef.endpoint);
  const signal = AbortSignal.timeout(5000);
  const opening = browsers.open('item-a', `${site}/first`, signal);
  const id = await published(browsers, 'item-a');

  cef.mount(id);
  await opening;
  await browsers.refresh(signal);
  expect(browsers.get('item-a')?.tabs).toMatchObject([{ url: `${site}/first`, title: 'Fixture' }]);

  cef.goBackToStart(id);
  await browsers.refresh(signal);
  expect(browsers.get('item-a')?.tabs).toEqual([{ id, url: '', title: '' }]);
});

test("a page elsewhere can't have its icon fetched from another port of this computer", async () => {
  const cef = fakeCef();
  const browsers = createDesktopBrowsers(cef.endpoint);
  const signal = AbortSignal.timeout(5000);
  const opening = browsers.open('item-a', `${site}/first`, signal);

  cef.mount(await published(browsers, 'item-a'));
  await opening;
  await browsers.refresh(signal);

  const icon = `${cef.endpoint}/icon.svg`;

  expect(browsers.get('item-a')?.tabs).toMatchObject([{ favicon: icon }]);
  expect(await browsers.favicon(icon, signal)).toBeUndefined();
});

test('the pane is available only while a desktop window is connected', () => {
  const browsers = createDesktopBrowsers();
  const first = browsers.connect();
  const second = browsers.connect();

  first();
  first();
  expect(browsers.available()).toBe(true);
  second();
  expect(browsers.available()).toBe(false);
});

test('a pane that never appears leaves no browser behind, and says what to do', async () => {
  const cef = fakeCef();
  const browsers = createDesktopBrowsers(cef.endpoint);
  const now = Date.now();
  let reads = 0;
  const clock = spyOn(Date, 'now').mockImplementation(() => now + reads++ * 10_000);

  try {
    await expect(
      browsers.open('item-a', `${site}/login`, AbortSignal.timeout(5000)),
    ).rejects.toThrow(
      'Open this chat in the Visor window, or set a Chrome debugging address in Settings, Browser.',
    );
    expect(browsers.get('item-a')).toBeUndefined();
  } finally {
    clock.mockRestore();
  }
});

const popupLog = () =>
  logged.flatMap(
    (line) =>
      /A popup message got (?:no reply: (.+)\.|(a reply)\.)$/
        .exec(line)
        ?.slice(1)
        .filter(Boolean) ?? [],
  );

test("a popup's message reaches its opener's frame only from the popup's own origin, to that origin", async () => {
  const auth = 'https://auth.test';
  const frame = `${auth}/__/auth/iframe?apiKey=key&appName=app`;
  // gapi gives the frame a fragment that changes every load, which the pane's list drops.
  const cef = fakeCef({ frames: [`${frame}#id=I0_1&rpctoken=2`] });
  const browsers = createDesktopBrowsers(cef.endpoint);
  const signal = AbortSignal.timeout(5000);
  const opening = browsers.open('item-a', `${site}/login`, signal);
  const opener = await published(browsers, 'item-a');

  cef.mount(opener);
  await opening;

  const popup = `${opener}-0a1b2c3d`;
  const adding = browsers.changeTab('item-a', { action: 'add', tab: popup }, signal);

  cef.mount(popup);
  await adding;
  await browsers.open('item-a', `${auth}/__/auth/handler?state=s`, signal);

  const message = { popup, opener, frame, origin: auth, data: { eventType: 'sendAuthEvent' } };

  const send = (change: Partial<typeof message>) =>
    browsers.frameMessage('item-a', { ...message, ...change }, signal);

  expect(await send({ origin: 'https://elsewhere.test' })).toBeUndefined();
  expect(await send({ frame: 'https://elsewhere.test/frame' })).toBeUndefined();
  expect(await send({ popup: `${opener}-ffffffff` })).toBeUndefined();
  expect(await send({ popup: opener })).toBeUndefined();
  expect(await browsers.frameMessage('item-b', message, signal)).toBeUndefined();
  expect(cef.commands.some((command) => command.method === 'Target.setAutoAttach')).toBe(false);

  expect(await send({ frame: `${auth}/elsewhere` })).toBeUndefined();

  expect(popupLog()).toEqual([
    'origin mismatch',
    'origin mismatch',
    'registry miss',
    'registry miss',
    'registry miss',
    'no frame target',
  ]);
  logged.length = 0;

  // A page its server sandboxed reads as the site in its address, but its real origin is opaque.
  cef.opaque.add(`${auth}/__/auth/handler?state=s`);
  expect(await send({})).toBeUndefined();
  cef.opaque.clear();

  expect(await send({})).toEqual({ status: 'done' });
  expect(popupLog()).toEqual(['origin mismatch', 'a reply']);
  expect(logged.join('\n')).not.toContain('sendAuthEvent');
  expect(cef.commands.filter((command) => command.sessionId)).toEqual(
    ['Page.getFrameTree', 'Page.createIsolatedWorld', 'Runtime.evaluate'].map((method) => ({
      target: `target-${opener}`,
      method,
      sessionId: 'frame-0',
    })),
  );

  const expression = cef.expressions.find((item) => item.includes('postMessage')) ?? '';

  const postedAt = (origin: string) => {
    const posted: unknown[] = [];

    runInNewContext(expression, {
      location: { origin },
      MessageChannel,
      setTimeout: () => 0,
      clearTimeout: () => {},
      window: {
        postMessage: (data: unknown, target: unknown) =>
          posted.push([structuredClone(data), target]),
      },
    });

    return posted;
  };

  expect(postedAt(auth)).toEqual([[{ eventType: 'sendAuthEvent' }, auth]]);
  expect(postedAt('https://elsewhere.test')).toEqual([]);
});

test("a popup's message reaches a frame from its opener's own site, whatever the fragment", async () => {
  const auth = 'http://127.0.0.1:43211';
  const frame = `${auth}/__/auth/iframe?apiKey=key&appName=app`;
  const cef = fakeCef({ children: [frame] });
  const browsers = createDesktopBrowsers(cef.endpoint);
  const signal = AbortSignal.timeout(5000);
  const opening = browsers.open('item-a', `${site}/login`, signal);
  const opener = await published(browsers, 'item-a');

  cef.mount(opener);
  await opening;

  const popup = `${opener}-0a1b2c3d`;
  const adding = browsers.changeTab('item-a', { action: 'add', tab: popup }, signal);

  cef.mount(popup);
  await adding;
  await browsers.open('item-a', `${auth}/__/auth/handler`, signal);

  const reply = await browsers.frameMessage(
    'item-a',
    { popup, opener, frame: `${frame}#id=I0_1&rpctoken=2`, origin: auth, data: {} },
    signal,
  );

  expect(reply).toEqual({ status: 'done' });
  expect(
    cef.commands.filter(
      (command) => command.target === `target-${opener}` && command.method === 'Runtime.evaluate',
    ),
  ).toHaveLength(1);
});

test("a popup's message that a slow Chrome leaves no time to answer is never posted to the frame", async () => {
  const auth = 'https://auth.test';
  const frame = `${auth}/__/auth/iframe?apiKey=key&appName=app`;
  const cef = fakeCef({ frames: [frame] });
  const browsers = createDesktopBrowsers(cef.endpoint);
  const signal = AbortSignal.timeout(10_000);
  const opening = browsers.open('item-a', `${site}/login`, signal);
  const opener = await published(browsers, 'item-a');

  cef.mount(opener);
  await opening;

  const popup = `${opener}-0a1b2c3d`;
  const adding = browsers.changeTab('item-a', { action: 'add', tab: popup }, signal);

  cef.mount(popup);
  await adding;
  await browsers.open('item-a', `${auth}/__/auth/handler`, signal);

  const message = { popup, opener, frame, origin: auth, data: { eventType: 'sendAuthEvent' } };

  // Each DevTools answer takes a third of a second, so the steps before the post use 2 s of the
  // 2.5 s, too little for the frame to answer in. Posted anyway, the message would reach the frame
  // with no reply to the popup, and again with Firebase's retry.
  cef.slow(330);

  expect(await browsers.frameMessage('item-a', message, signal)).toBeUndefined();
  expect(cef.expressions.filter((item) => item.includes('postMessage'))).toEqual([]);
  expect(popupLog()).toEqual(['timeout while delivering in the frame']);
});

test('a connected native transport takes precedence over the default endpoint until it disconnects', () => {
  const browsers = createDesktopBrowsers('http://127.0.0.1:9433');
  const transport = { listTargets: async () => [] };

  expect(browsers.available()).toBe(false);
  expect(browsers.transport).toBeUndefined();

  const releaseElectrobun = browsers.connect();
  const releaseNative = browsers.connect(transport);

  expect(browsers.available()).toBe(true);
  expect(browsers.transport).toBe(transport);

  releaseNative();
  expect(browsers.available()).toBe(true);
  expect(browsers.transport).toBeUndefined();

  releaseElectrobun();
  expect(browsers.available()).toBe(false);
});
