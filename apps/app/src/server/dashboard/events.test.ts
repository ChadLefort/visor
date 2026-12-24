import { afterEach, expect, setSystemTime, spyOn, test, vi } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { TextContent, ThinkingContent } from '@earendil-works/pi-ai';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import { LiveDoc, MemoryStorage } from '@earendil-works/pi-durable';
import type { ConversationId, Harness } from '@earendil-works/pi-durable';
import { DEFAULT_SEARCH_ENGINE } from '@visor/shared/browser/search-engine';
import { INSTANCES_EVENT, LINKED_NOW_EVENT } from '@visor/shared/link/instances';
import type { ProviderUsageAccount } from '@visor/shared/models/provider-usage';
import { dashboardEventsPath, SSE_EVENTS } from '@visor/shared/streams/transport';
import type { TerminalChatStatus } from '@visor/shared/terminal/terminal-harness';
import { eventually } from '@visor/testing/eventually.fixture';

import { HEARTBEAT_MS } from '~/lib/http/response.server';
import { createBrowserActions } from '~/server/browser/actions';
import { createChatPanes } from '~/server/browser/panes';
import { MAC, relayedPanesFixture } from '~/server/browser/relay/link.fixture';
import { JiraDoc } from '~/server/jira/jira';
import { createProviderUsage } from '~/server/models/usage/provider-usage';
import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { GUEST_ASKS_EVENT, GUEST_MEMORY_EVENT } from '~/server/vm-visors/guest-route';
import { TodosDoc } from '~/server/workflow/documents';
import type { Engine } from '~/server/workflow/engine';

import { createEvents } from './events';
import { createDashboardRoutes } from './route';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  vi.useRealTimers();
  setSystemTime();

  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

// One conversation's stream on a fake clock, its agent reading usage from `transport` each time.
const openUsageStream = async (ttlMs: number, transport: () => Promise<ProviderUsageAccount>) => {
  let now = Date.now();
  const usage = createProviderUsage({ now: () => now, ttlMs, transport });
  const selection = { provider: 'openai' };

  await eventually(() => usage.readSnapshot(selection).state !== 'loading');
  vi.useFakeTimers();
  setSystemTime(new Date(now));

  const id = 1 as ConversationId;
  const abort = new AbortController();
  const streams = new Set<() => void>();
  const reads = new Set<Promise<void>>();
  const chunks: string[] = [];
  const state = { status: 'running', fast: false };
  let sessionChecks = 0;

  const commits = {
    count: 0,
    settled: 0,
    conversations: new Map([[id, 0]]),
    settledConversations: new Map(),
    owners: new Map(),
  };

  const watchers = new Set<() => void>();

  const app = {
    root: { id: 2 },
    watchCommits: (watcher: () => void) => {
      watchers.add(watcher);

      return () => watchers.delete(watcher);
    },
    harness: { observeDoc: async () => undefined },
    commits,
    conversations: {
      follow: () => ({
        read: async () => ({
          messages: [],
          partial: '',
          ticket: { status: state.status },
          agent: { fast: state.fast, providerUsage: usage.readSnapshot(selection) },
        }),
        release: () => {},
      }),
    },
    browserExtension: { control: { subscribe: () => () => {} } },
  } as unknown as Application;

  const events = createEvents({
    app,
    streams,
    reads,
    authenticated: async () => {
      sessionChecks++;

      return true;
    },
    finish: () => undefined,
  });

  const response = events.snapshot(
    new Request('http://localhost/events', { signal: abort.signal }),
    'chat',
    id,
  );

  const reading = (async () => {
    for await (const chunk of response.body!) chunks.push(new TextDecoder().decode(chunk));
  })();

  const tick = async () => {
    now += 150;
    setSystemTime(new Date(now));
    vi.advanceTimersByTime(150);
    await Promise.all(reads);
  };

  await Promise.all(reads);

  return {
    chunks,
    state,
    sessionChecks: () => sessionChecks,
    tick,
    run: async (ms: number) => {
      for (let step = 0; step < ms / 150; step++) await tick();
    },
    commit: () => {
      commits.conversations.set(id, (commits.conversations.get(id) ?? 0) + 1);

      for (const watcher of watchers) watcher();
    },
    close: async () => {
      abort.abort();
      await reading;
      await usage.close();
      expect(streams.size).toBe(0);
    },
  };
};

const usageAccount = (observedAt: number, percentage: number): ProviderUsageAccount => ({
  label: 'Codex',
  credentialSource: 'pi',
  status: 'success',
  observedAt: new Date(observedAt).toISOString(),
  cacheAgeMs: 0,
  stale: false,
  limits: [
    {
      label: 'Weekly limit',
      kind: 'window',
      percentage,
      percentageMeaning: 'used',
      resetLabel: null,
      resetAt: null,
    },
  ],
});

const PING = 'event: ping\ndata:\n\n';

test('a quiet conversation sends only tiny keepalives for a fake-clocked minute', async () => {
  const stream = await openUsageStream(120_000, async () => usageAccount(Date.now(), 20));

  try {
    expect(stream.chunks.shift()).toStartWith('event: snapshot\n');

    const checked = stream.sessionChecks();

    await stream.run(60_000);

    expect(stream.sessionChecks() - checked).toBeLessThanOrEqual(60_000 / HEARTBEAT_MS);
    expect(stream.chunks.length).toBeGreaterThan(0);
    expect(stream.chunks.every((chunk) => chunk === PING)).toBe(true);
    expect(Buffer.byteLength(stream.chunks.join(''))).toBeLessThan(1024);
    stream.chunks.length = 0;

    for (const next of ['waiting', 'running', 'completed']) {
      stream.state.status = next;
      stream.commit();
      await stream.tick();
      expect(stream.chunks.pop()).toContain(`"status":"${next}"`);
    }

    stream.state.fast = true;
    await stream.run(5250);

    expect(stream.chunks.some((chunk) => chunk.includes('"fast":true'))).toBe(true);
  } finally {
    await stream.close();
  }
});

test('usage read again to the same limits sends nothing, and a change, a failure or other agent state still does', async () => {
  const reading = { percentage: 20, fail: false, gate: Promise.resolve() };

  const stream = await openUsageStream(30_000, async () => {
    await reading.gate;

    if (reading.fail) throw new Error('The provider is down.');

    return usageAccount(Date.now(), reading.percentage);
  });

  try {
    expect(stream.chunks.shift()).toStartWith('event: snapshot\n');

    await stream.run(95_000);

    expect(stream.chunks.every((chunk) => chunk === PING)).toBe(true);
    stream.chunks.length = 0;

    // The next read stays in flight while the model's fast mode changes.
    const gate = Promise.withResolvers<void>();

    reading.gate = gate.promise;
    await stream.run(30_000);
    stream.state.fast = true;
    await stream.run(5250);

    const fast = stream.chunks.filter((chunk) => chunk !== PING);

    expect(fast).toHaveLength(1);
    expect(fast[0]).toContain('"fast":true');
    expect(fast[0]).toContain('"state":"ready"');
    stream.chunks.length = 0;

    gate.resolve();
    reading.gate = Promise.resolve();
    await stream.run(10_000);

    expect(stream.chunks.every((chunk) => chunk === PING)).toBe(true);

    reading.percentage = 45;
    await stream.run(35_250);

    expect(stream.chunks.some((chunk) => chunk.includes('"percentage":45'))).toBe(true);
    stream.chunks.length = 0;

    reading.fail = true;
    await stream.run(35_250);

    expect(stream.chunks.some((chunk) => chunk.includes('"stale":true'))).toBe(true);
  } finally {
    await stream.close();
  }
});

// The fixture application's streams on fake timers, so each tick runs when the test says. Tickets
// named by `keys` have their first reply in and their documents created by a first read first, so
// nothing more commits to them on its own.
const openStreams = async (keys: string[] = []) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-events-'));

  const app = await openFixtureApplication({
    config: { ...loadConfig({ JIRA_WORKSPACE: root }), database: join(root, 'state.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    jiraReader: async () => [],
  });

  const abort = new AbortController();

  cleanups.push(async () => {
    abort.abort();
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const tickets: ConversationId[] = [];

  for (const key of keys) {
    await app.jira.createTicket({ key, summary: key, description: '' });
    await settleChat(app, key);
    await app.conversations.snapshot(key);
    tickets.push(await app.conversations.conversationId(key));
  }

  await app.dashboard();

  const streams = new Set<() => void>();
  const reads = new Set<Promise<void>>();

  vi.useFakeTimers();

  const events = createEvents({
    app,
    streams,
    reads,
    authenticated: async () => true,
    finish: () => undefined,
  });

  const decoder = new TextDecoder();

  return {
    app,
    tickets,
    request: () => new Request('http://localhost/events', { signal: abort.signal }),
    reader: (response: Response) => {
      if (!response.body) throw new Error('Missing event stream.');

      const reader = response.body.getReader();

      return { reader, next: async () => decoder.decode((await reader.read()).value) };
    },
    tick: async (ms: number) => {
      vi.advanceTimersByTime(ms);
      await Promise.all(reads);
    },
    poll: () =>
      app.root.commit(async (tx) => {
        (await tx.doc(JiraDoc, app.root.id)).lastPoll = new Date().toISOString();
      }, BACKGROUND_CONTEXT),
    events,
  };
};

test("the dashboard's stream doesn't reread while nothing is committed, and does once something is", async () => {
  const { app, events, request, reader, tick, poll } = await openStreams();
  const readDashboard = spyOn(app.sharedDashboard, 'read');
  const stream = reader(events.dashboard(request()));

  expect(await stream.next()).toStartWith('event: dashboard\n');

  for (let step = 0; step < 6; step++) await tick(750);

  expect(readDashboard).toHaveBeenCalledTimes(1);

  await poll();
  await tick(750);
  expect(readDashboard).toHaveBeenCalledTimes(2);
});

test("a conversation's stream rereads only after its own commits", async () => {
  const { app, tickets, events, request, reader, tick } = await openStreams(['PROJ-1', 'PROJ-2']);
  const [watchedId, busyId] = tickets;

  if (!watchedId || !busyId) throw new Error('Missing fixture tickets.');

  const follow = app.conversations.follow;
  const read: string[] = [];

  spyOn(app.conversations, 'follow').mockImplementation((key, id, options) => {
    const followed = follow(key, id, options);

    return {
      ...followed,
      read: (live) => {
        read.push(key);

        return followed.read(live);
      },
    };
  });

  const reads = (key: string) => read.filter((each) => each === key).length;
  const watched = reader(events.snapshot(request(), 'PROJ-1', watchedId));
  const busy = reader(events.snapshot(request(), 'PROJ-2', busyId));

  expect(await watched.next()).toStartWith('event: snapshot\n');
  expect(await busy.next()).toStartWith('event: snapshot\n');

  const addTodo = (id: ConversationId, subject: string) =>
    app.harness.commit(async (tx) => {
      (await tx.doc(TodosDoc, id)).items = [{ id: '1', subject, status: 'pending' }];
    }, BACKGROUND_CONTEXT);

  await addTodo(busyId, 'Busy work');
  await tick(150);
  expect(await busy.next()).toContain('Busy work');

  for (let step = 0; step < 3; step++) await tick(150);

  expect(reads('PROJ-1')).toBe(1);

  await addTodo(watchedId, 'Watched work');
  await tick(150);
  expect(await watched.next()).toContain('Watched work');
  expect(reads('PROJ-1')).toBe(2);
});

test("a reply's first thinking and first text go out at once, and the rest at the stream's pace", async () => {
  const { app, tickets, events, request, reader, tick } = await openStreams(['PROJ-1']);
  const [id] = tickets;

  if (!id) throw new Error('Missing fixture ticket.');

  const { revision, settings } = await app.settings.snapshot();

  await app.settings.update({ revision, settings: { ...settings, showThinking: true } });

  const stream = reader(events.snapshot(request(), 'PROJ-1', id));

  expect(await stream.next()).toStartWith('event: snapshot\n');

  const { role, api, provider, model, usage, timestamp } = fauxAssistantMessage([]);
  const reply = { role, api, provider, model, usage, timestamp };

  const show = (content: (TextContent | ThinkingContent)[]) =>
    app.harness.commit(async (tx) => {
      (await tx.doc(LiveDoc, id)).generation = {
        attempt: 1,
        message: { ...reply, content, stopReason: 'pending' as const },
      };
    }, BACKGROUND_CONTEXT);

  await show([{ type: 'thinking', thinking: 'The chamber' }]);
  expect(await stream.next()).toContain('The chamber');

  await show([{ type: 'text', text: 'It' }]);
  expect(await stream.next()).toContain('"It"');

  await show([{ type: 'text', text: 'It is' }]);
  await show([{ type: 'text', text: 'It is open.' }]);
  await tick(150);
  expect(await stream.next()).toContain('" is open."');
});

test('a stream that falls behind gets nothing new until it catches up, and ends after half a minute', async () => {
  const { app, events, request, tick, poll } = await openStreams();
  const dashboard = await app.dashboard();
  let revision = 0;

  const readDashboard = spyOn(app.sharedDashboard, 'read').mockImplementation(async () => ({
    ...dashboard,
    jira: { ...dashboard.jira, error: `${revision++}${'é'.repeat(600_000)}` },
  }));

  const response = events.dashboard(request());

  if (!response.body) throw new Error('Missing event stream.');

  const closed = response.body.getReader().closed.then(
    () => 'closed',
    (error: unknown) => (error instanceof Error ? error.message : ''),
  );

  await tick(0);

  // oxlint-disable-next-line visor/comments -- a slow phone must not be cut off
  // A reader that's behind gets nothing new, even as things commit, and no pings past its backlog,
  // so a slow phone isn't cut off.
  for (let step = 0; step < 8; step++) {
    await poll();
    await tick(1500);
  }

  expect(readDashboard).toHaveBeenCalledTimes(1);
  expect(await Promise.race([closed, Promise.resolve('open')])).toBe('open');

  // One that stays behind for half a minute is.
  await poll();

  for (let step = 0; step < 42; step++) await tick(750);

  expect(await closed).toContain('Stream consumer is too slow');
});

const windowOf = async (query: string) => {
  const own = { windows: 0 };

  const desktopBrowsers = {
    connect: () => {
      own.windows += 1;

      return () => {};
    },
    available: () => own.windows > 0,
  } as unknown as Parameters<typeof createChatPanes>[0];

  const { panes: relayedPanes } = relayedPanesFixture();
  const abort = new AbortController();

  const app = {
    commits: { settled: 0 },
    watchCommits: () => () => {},
    sharedDashboard: { read: async () => ({}), watch: () => () => {} },
    browserExtension: { pairings: { subscribe: () => () => {} } },
    terminals: { watchHarnesses: () => () => {} },
    settings: {
      instances: { watch: () => () => {} },
      watch: () => () => {},
    },
    link: { watchLinked: () => () => {}, watchVms: () => () => {} },
    chats: {},
    browser: createBrowserActions({
      harness: {} as Harness,
      engine: {} as Engine,
      tools: { desktopBrowsers, panes: createChatPanes(desktopBrowsers, relayedPanes) },
      searchEngine: async () => DEFAULT_SEARCH_ENGINE,
      favorites: async () => [],
    }),
  } as unknown as Application;

  const events = createEvents({
    app,
    streams: new Set(),
    reads: new Set(),
    authenticated: async () => true,
    finish: () => undefined,
  });

  cleanups.push(async () => abort.abort());

  await createDashboardRoutes(app, events).request(
    new Request(`http://localhost/events${query}`, { signal: abort.signal }),
  );

  return { own: desktopBrowsers.available(), linked: relayedPanes.available() };
};

const queryOf = (window: Parameters<typeof dashboardEventsPath>[0]) =>
  dashboardEventsPath(window).slice(dashboardEventsPath().length);

test("another computer's window names that computer, and never counts as this instance's own", async () => {
  const cases: [string, { own: boolean; linked: boolean }][] = [
    ['', { own: false, linked: false }],
    ['?desktop=0', { own: false, linked: false }],
    [queryOf('own'), { own: true, linked: false }],
    [queryOf({ paneHost: MAC }), { own: false, linked: true }],
    [`?${new URLSearchParams({ paneHost: MAC })}`, { own: false, linked: true }],
    ['?desktop=1&paneHost=not%20an%20address', { own: false, linked: false }],
    [
      `?${new URLSearchParams({ desktop: '1', paneHost: `${MAC}/${'x'.repeat(2048)}` })}`,
      { own: false, linked: false },
    ],
    [
      `?${new URLSearchParams({ desktop: '1', paneHost: ` ${MAC} ` })}`,
      { own: false, linked: false },
    ],
    [
      `?${new URLSearchParams({ desktop: '1', paneHost: 'https://unlinked.example' })}`,
      { own: false, linked: false },
    ],
  ];

  for (const [query, opened] of cases) {
    expect({ query, ...(await windowOf(query)) }).toEqual({ query, ...opened });
  }
});

test('the dashboard stream tells a page what each open shell runs, then each change', async () => {
  let tell = (_id: string, _status: TerminalChatStatus) => {};
  let stopped = false;

  const app = {
    commits: { settled: 0 },
    watchCommits: () => () => {},
    sharedDashboard: { read: async () => ({}), watch: () => () => {} },
    browserExtension: { pairings: { subscribe: () => () => {} } },
    terminals: {
      watchHarnesses: (listener: typeof tell) => {
        tell = listener;
        listener('home', { harness: null });

        return () => (stopped = true);
      },
    },
    settings: {
      instances: { watch: () => () => {} },
      watch: () => () => {},
    },
    link: { watchLinked: () => () => {}, watchVms: () => () => {} },
    chats: {},
  } as unknown as Application;

  const events = createEvents({
    app,
    streams: new Set(),
    reads: new Set(),
    authenticated: async () => true,
    finish: () => undefined,
  });

  const leave = new AbortController();

  const response = await createDashboardRoutes(app, events).request(
    new Request('http://localhost/events', { signal: leave.signal }),
  );

  tell('home', { harness: 'pi', mark: 'pi', name: 'Pi', interrupt: 'escape' });

  const reader = response.body?.getReader();
  let text = '';

  while (!text.includes('"pi"')) {
    const chunk = await reader?.read();

    if (!chunk || chunk.done) break;

    text += new TextDecoder().decode(chunk.value);
  }

  leave.abort();

  const sent = text
    .split('\n\n')
    .filter((event) => event.startsWith(`event: ${SSE_EVENTS.terminalHarness}\n`))
    .map((event) => JSON.parse(event.slice(event.indexOf('data: ') + 6)));

  expect(sent).toEqual([
    { terminalId: 'home', status: { harness: null } },
    { terminalId: 'home', status: { harness: 'pi', mark: 'pi', name: 'Pi', interrupt: 'escape' } },
  ]);
  expect(stopped).toBe(true);
});

test('the dashboard stream sends a theme chosen elsewhere without waiting for a tick', async () => {
  const { app, events, request, reader } = await openStreams();
  const streams = [reader(events.dashboard(request())), reader(events.dashboard(request()))];

  for (const stream of streams) expect(await stream.next()).toStartWith('event: dashboard\n');

  await app.settings.appearance.update((current) => ({ ...current, theme: 'github-light' }));

  for (const stream of streams) expect(await stream.next()).toContain('"theme":"github-light"');
});

test('the dashboard stream tells a page once the instance list changes, as linking saves it', async () => {
  const { app, events, request, reader } = await openStreams();
  const stream = reader(events.dashboard(request()));

  expect(await stream.next()).toStartWith('event: dashboard\n');

  const saved = await app.settings.snapshot();

  await app.settings.update({
    revision: saved.revision,
    settings: {
      ...saved.settings,
      instances: [{ name: 'Mac M1', url: 'https://visor-m1.local:3141' }],
    },
  });
  // Any saved setting tells the page to read them again; a changed instance list says so as well.
  expect([await stream.next(), await stream.next()].toSorted()).toEqual([
    `event: ${INSTANCES_EVENT}\ndata: {}\n\n`,
    `event: ${SSE_EVENTS.settingsChanged}\ndata: {}\n\n`,
  ]);
});

test('the dashboard stream tells a page once what a linked instance has on changes', async () => {
  const { app, events, request, reader } = await openStreams();
  const heard = new Set<() => void>();

  spyOn(app.link, 'watchLinked').mockImplementation((listener) => {
    heard.add(listener);

    return () => heard.delete(listener);
  });

  const stream = reader(events.dashboard(request()));

  expect(await stream.next()).toStartWith('event: dashboard\n');

  for (const listener of heard) listener();

  expect(await stream.next()).toBe(`event: ${LINKED_NOW_EVENT}\ndata: {}\n\n`);
});

test('the dashboard stream tells the computer a VM belongs to what waits for it there', async () => {
  const { app, events, request, reader } = await openStreams();
  const waiting = [{ key: 'first', change: { id: '/work/shop', text: 'Deploys on Friday.' } }];
  let tell = (_waiting: unknown) => {};
  let ask = () => {};

  Object.assign(app.chats, {
    forHost: {
      asks: {
        watch: (listener: typeof ask) => {
          ask = listener;

          return () => {};
        },
      },
      memory: {
        watch: (listener: typeof tell) => {
          tell = listener;

          return () => {};
        },
      },
    },
  });

  const stream = reader(events.dashboard(request()));

  expect(await stream.next()).toStartWith('event: dashboard\n');
  tell(waiting);
  expect(await stream.next()).toBe(
    `event: ${GUEST_MEMORY_EVENT}\ndata: ${JSON.stringify({ waiting })}\n\n`,
  );
  ask();
  expect(await stream.next()).toBe(`event: ${GUEST_ASKS_EVENT}\ndata: {}\n\n`);
});
