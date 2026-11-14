import { afterEach, expect, it, setSystemTime } from 'bun:test';

import type { Dashboard } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';

import { createMemorySecretRows } from '@/server/database/secret-rows';
import { fakeInterval } from '@/server/interval.fixture';

import { parseSubscription } from './config';
import { createPushService } from './service';
import { toBase64Url } from './web-push';

const chat = (status: Ticket['status']): Ticket => ({
  key: 'chat-1',
  source: 'local',
  kind: 'chat',
  summary: 'Morning briefing',
  description: '',
  conversationId: 'conversation-1',
  mode: 'manual',
  status,
  stage: 'research',
  stages: [],
  results: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const close of cleanups.splice(0)) close();

  setSystemTime();
});

const fakePush = (options: Parameters<typeof createPushService>[0]) => {
  const push = fakeInterval(createPushService(options));

  cleanups.push(push.close);

  return push;
};

const browserSubscription = async (endpoint: string) => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ]);

  return {
    endpoint,
    keys: {
      p256dh: toBase64Url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))),
      auth: toBase64Url(crypto.getRandomValues(new Uint8Array(16))),
    },
  };
};

type Link = Parameters<typeof createPushService>[0]['link'];

const setup = (
  instances = [{ name: 'MacBook', url: 'https://pi-mac.example.com' }],
  link?: Link,
) => {
  const posted: { url: string; headers: Headers; body: string }[] = [];
  let status = 201;
  let current: Dashboard = {
    tickets: [],
    chats: [chat('running')],
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    archivedTickets: 0,
    doneTodos: 0,
    capabilities: { worktrees: false, chrome: false },
  };

  const push = fakePush({
    row: createMemorySecretRows()('push'),
    dashboard: async () => current,
    quietChats: async () => new Set(),
    instances: async () => instances,
    ...(link ? { link } : {}),
    fetch: (async (url: string | URL | Request, init?: RequestInit) => {
      const request = new Request(url, init);

      posted.push({ url: request.url, headers: request.headers, body: await request.text() });

      return new Response(null, { status });
    }) as typeof fetch,
  });

  return {
    push,
    posted,
    respond: (next: number) => {
      status = next;
    },
    finish: () => {
      current = { ...current, chats: [chat('waiting')] };
    },
    set: (status: Ticket['status']) => {
      current = { ...current, chats: [chat(status)] };
    },
  };
};

it('sends a finished chat to subscribed devices and forgets devices that are gone', async () => {
  const { push, posted, respond, finish } = setup();

  await push.start();
  expect(push.settings().publicKey).toHaveLength(87);

  await push.subscribe({
    subscription: await browserSubscription('https://web.push.apple.com/device-1'),
    origin: 'https://pi.example.com',
  });
  expect(push.settings().devices).toBe(1);

  respond(410);
  finish();
  await push.fire();

  expect(posted.map((request) => request.url)).toEqual(['https://web.push.apple.com/device-1']);
  expect(posted[0]?.headers.get('content-encoding')).toBe('aes128gcm');
  expect(push.settings().devices).toBe(0);
});

it('pushes nothing about a chat someone has in view, and nothing while the desktop app is in front', async () => {
  const { push, posted, finish } = setup();

  await push.start();
  await push.subscribe({
    subscription: await browserSubscription('https://web.push.apple.com/device-1'),
    origin: 'https://pi.example.com',
  });

  // Open on the phone when it finishes: taken as seen, so it doesn't come back later either.
  push.presence({ page: 'phone-page-1', conversation: 'chat-1', desktopFocused: false });
  finish();
  await push.fire();
  push.presence({ page: 'phone-page-1', desktopFocused: false });
  await push.fire();

  expect(posted).toEqual([]);
});

it('keeps notices off the phone while this instance’s desktop is in front, and sends them once it isn’t', async () => {
  const forwarded = { url: 'https://visor-tower.example.com', headers: {} };

  const { push, posted, set } = setup(undefined, {
    forward: () => forwarded,
    sender: () => undefined,
  });

  await push.start();
  push.presence({ page: 'desk-page-01', desktopFocused: true });
  set('waiting');
  await push.fire();
  expect(posted).toEqual([]);

  // The owner leaves the desk, and the chat answers again.
  push.presence({ page: 'desk-page-01', desktopFocused: false });
  set('running');
  await push.fire();
  set('waiting');
  await push.fire();

  expect(posted.map((request) => request.url)).toEqual([
    'https://visor-tower.example.com/api/push/relay',
  ]);
});

it("refuses subscriptions that don't point at a browser push service", async () => {
  const { push } = setup();

  await push.start();

  for (const endpoint of ['http://web.push.apple.com/x', 'https://evil.example.com/push']) {
    const subscription = await browserSubscription(endpoint);

    // What the route does with the body.
    expect(() => parseSubscription({ subscription, origin: 'https://pi.example.com' })).toThrow(
      'push subscription',
    );
  }
});

it('sends notices to the leading linked instance, which sends them on for linked senders only', async () => {
  const signed = { Authorization: 'Bearer key', 'x-visor-instance': 'https://pi-mac.example.com' };

  const hub = setup(undefined, {
    forward: () => undefined,
    sender: (headers) =>
      headers.get('authorization') === 'Bearer key' ? 'https://pi-mac.example.com' : undefined,
  });

  const mac = setup([], {
    forward: () => ({ url: 'https://visor-tower.example.com', headers: signed }),
    sender: () => undefined,
  });

  await hub.push.start();
  await mac.push.start();
  expect(mac.push.settings().forward).toBe('https://visor-tower.example.com');

  mac.finish();
  await mac.push.fire();

  const sent = mac.posted[0];

  expect(sent?.url).toBe('https://visor-tower.example.com/api/push/relay');
  expect(sent?.headers.get('x-visor-instance')).toBe('https://pi-mac.example.com');

  const notice: unknown = JSON.parse(sent?.body ?? '{}');

  await hub.push.subscribe({
    subscription: await browserSubscription('https://fcm.googleapis.com/fcm/send/phone'),
    origin: 'https://visor-tower.example.com',
  });

  expect(await hub.push.relay(new Headers({ Authorization: 'Bearer wrong' }), notice)).toBe(false);
  expect(await hub.push.relay(new Headers(signed), notice)).toBe(true);
  expect(hub.posted.map((request) => request.url)).toEqual([
    'https://fcm.googleapis.com/fcm/send/phone',
  ]);
});

it('stops polling when closed while still starting, and says why a start failed', async () => {
  let polls = 0;

  const push = fakePush({
    row: createMemorySecretRows()('push'),
    // Forwarding to the leading linked instance, so there's someone to poll for.
    link: {
      forward: () => ({ url: 'https://visor-tower.example.com', headers: {} }),
      sender: () => undefined,
    },
    fetch: (async () => new Response(null, { status: 201 })) as unknown as typeof fetch,
    dashboard: async () => {
      polls++;

      return {
        tickets: [],
        chats: [],
        jira: { enabled: false, baseline: false },
        archivedCount: 0,
        archivedTickets: 0,
        doneTodos: 0,
        capabilities: { worktrees: false, chrome: false },
      };
    },
    quietChats: async () => new Set(),
    instances: async () => [],
  });

  const starting = push.start();

  push.close();
  await starting;

  expect(push.scheduled()).toBe(false);
  await push.fire();
  expect(polls).toBe(1);

  const broken = fakePush({
    row: {
      ...createMemorySecretRows()('push'),
      read: async () => Promise.reject(new Error('Locked.')),
    },
    dashboard: async () => Promise.reject(new Error('Unused.')),
    quietChats: async () => new Set(),
    instances: async () => [],
  });

  await expect(broken.start()).rejects.toThrow('Locked.');
  expect(broken.settings().error).toBe('Locked.');
});

it('builds no dashboard while no phone or instance is listening', async () => {
  let reads = 0;

  const push = fakePush({
    row: createMemorySecretRows()('push'),
    dashboard: async () => {
      reads++;

      throw new Error('Nobody is listening.');
    },
    quietChats: async () => new Set(),
    instances: async () => [],
  });

  await push.start();
  await push.fire();

  expect(reads).toBe(0);
});

it('reads the dashboard again only after a commit or once a snooze ends', async () => {
  let reads = 0;
  let commits = 0;

  let current: Dashboard = {
    tickets: [],
    chats: [chat('running')],
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    archivedTickets: 0,
    doneTodos: 0,
    capabilities: { worktrees: false, chrome: false },
  };

  const push = fakePush({
    row: createMemorySecretRows()('push'),
    dashboard: async () => {
      reads++;

      return current;
    },
    commits: () => commits,
    quietChats: async () => new Set(),
    instances: async () => [],
    // Forwarding to a leading instance, so there's someone listening.
    link: { forward: () => ({ url: 'https://lead.example.com', headers: {} }), sender: () => '' },
    fetch: (async (_url: string | URL | Request, _init?: RequestInit) =>
      new Response(null, { status: 202 })) as typeof fetch,
  });

  setSystemTime(new Date('2026-11-01T12:00:00Z'));
  await push.start();
  await push.fire();
  expect(reads).toBe(1);

  commits++;
  current = {
    ...current,
    tickets: [
      { ...chat('blocked'), key: 'PROJ-1', kind: 'coding', snoozedUntil: '2026-11-01T12:10:00Z' },
    ],
  };

  await push.fire();
  await push.fire();
  expect(reads).toBe(2);

  setSystemTime(new Date('2026-11-01T12:10:00Z'));
  await push.fire();
  expect(reads).toBe(3);
});

it('reads the dashboard again every couple of minutes while another calendar is connected', async () => {
  let reads = 0;
  let external = true;

  const push = fakePush({
    row: createMemorySecretRows()('push'),
    dashboard: async () => {
      reads++;

      return {
        tickets: [],
        chats: [],
        jira: { enabled: false, baseline: false },
        archivedCount: 0,
        archivedTickets: 0,
        doneTodos: 0,
        capabilities: { worktrees: false, chrome: false },
      };
    },
    commits: () => 0,
    quietChats: async () => new Set(),
    // Google's calendars alone, with no Home Assistant on the dashboard.
    externalCalendars: async () => external,
    instances: async () => [],
    link: { forward: () => ({ url: 'https://lead.example.com', headers: {} }), sender: () => '' },
    fetch: (async (_url: string | URL | Request, _init?: RequestInit) =>
      new Response(null, { status: 202 })) as typeof fetch,
  });

  setSystemTime(new Date('2026-11-01T12:00:00Z'));
  await push.start();
  await push.fire();
  setSystemTime(new Date('2026-11-01T12:02:00Z'));
  await push.fire();
  expect(reads).toBe(2);

  external = false;
  setSystemTime(new Date('2026-11-01T12:04:00Z'));
  await push.fire();
  setSystemTime(new Date('2026-11-01T12:06:00Z'));
  await push.fire();
  expect(reads).toBe(3);
});

it('still sends a notice whose snooze ends while a poll looks at it', async () => {
  let commits = 0;
  const forwarded: string[] = [];
  const ends = '2026-11-01T12:10:00.000Z';
  let looked = false;

  let current: Dashboard = {
    tickets: [],
    chats: [],
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    archivedTickets: 0,
    doneTodos: 0,
    capabilities: { worktrees: false, chrome: false },
  };

  const push = fakePush({
    row: createMemorySecretRows()('push'),
    dashboard: async () => current,
    commits: () => commits,
    quietChats: async () => new Set(),
    instances: async () => [],
    link: { forward: () => ({ url: 'https://lead.example.com', headers: {} }), sender: () => '' },
    fetch: (async (_url: string | URL | Request, init?: RequestInit) => {
      forwarded.push(String(init?.body));

      return new Response(null, { status: 202 });
    }) as typeof fetch,
  });

  setSystemTime(new Date('2026-11-01T12:09:59.999Z'));
  await push.start();
  await push.fire();

  commits++;
  current = {
    ...current,
    tickets: [
      {
        ...chat('blocked'),
        key: 'PROJ-1',
        kind: 'coding',
        // The snooze ends just after the poll's first look at it.
        get snoozedUntil() {
          if (!looked) setSystemTime(new Date('2026-11-01T12:10:00.001Z'));

          looked = true;

          return ends;
        },
      },
    ],
  };

  await push.fire();
  expect(forwarded).toHaveLength(0);

  await push.fire();
  expect(forwarded).toHaveLength(1);
  expect(forwarded[0]).toContain('PROJ-1');
});

it('notifies once as an event’s lead time comes and a to-do comes due, with no commit between', async () => {
  const forwarded: string[] = [];
  let reads = 0;

  const current: Dashboard = {
    tickets: [],
    chats: [],
    todos: [
      {
        id: 'todo-12345678-1234-4234-8234-123456789abc',
        revision: 0,
        title: 'Water the plants',
        notes: '',
        dueAt: '2026-11-01T12:20:00.000Z',
        createdAt: '2026-11-01T09:00:00.000Z',
        updatedAt: '2026-11-01T09:00:00.000Z',
      },
    ],
    upcoming: {
      events: [],
      home: [
        {
          id: 'calendar.work|standup|1',
          calendar: { id: 'calendar.work', name: 'Work' },
          title: 'Standup',
          time: {
            kind: 'timed',
            start: '2026-11-01T12:30:00.000Z',
            end: '2026-11-01T12:45:00.000Z',
          },
        },
      ],
    },
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    archivedTickets: 0,
    doneTodos: 0,
    capabilities: { worktrees: false, chrome: false },
  };

  const push = fakePush({
    row: createMemorySecretRows()('push'),
    dashboard: async () => {
      reads++;

      return current;
    },
    commits: () => 0,
    quietChats: async () => new Set(),
    instances: async () => [],
    link: { forward: () => ({ url: 'https://lead.example.com', headers: {} }), sender: () => '' },
    fetch: (async (_url: string | URL | Request, init?: RequestInit) => {
      forwarded.push(String(init?.body));

      return new Response(null, { status: 202 });
    }) as typeof fetch,
  });

  const titles = () => forwarded.map((body) => JSON.parse(body).title);

  setSystemTime(new Date('2026-11-01T12:00:00Z'));
  await push.start();
  await push.fire();
  expect(reads).toBe(1);

  setSystemTime(new Date('2026-11-01T12:15:00Z'));
  await push.fire();
  await push.fire();
  expect(reads).toBe(2);
  expect(titles()).toEqual(['Standup in 15 min']);
  expect(JSON.parse(forwarded[0] ?? '{}').path).toBe(
    '/calendar?date=2026-11-01&home=calendar.work%7Cstandup%7C1',
  );

  setSystemTime(new Date('2026-11-01T12:20:00Z'));
  await push.fire();
  setSystemTime(new Date('2026-11-01T12:30:00Z'));
  await push.fire();
  expect(titles()).toEqual(['Standup in 15 min', 'Water the plants is due']);
});

it('leaves a reminder to the desktop app while it’s in front, and pushes the next one once it isn’t', async () => {
  const forwarded: string[] = [];

  const meeting = (id: string, start: string) => ({
    id,
    calendar: { id: 'calendar.work', name: 'Work' },
    title: id,
    time: { kind: 'timed' as const, start, end: '2026-11-01T14:00:00.000Z' },
  });

  const current: Dashboard = {
    tickets: [],
    chats: [],
    upcoming: {
      events: [],
      home: [
        meeting('Standup', '2026-11-01T12:30:00.000Z'),
        meeting('Planning', '2026-11-01T13:00:00.000Z'),
      ],
    },
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    archivedTickets: 0,
    doneTodos: 0,
    capabilities: { worktrees: false, chrome: false },
  };

  const push = fakePush({
    row: createMemorySecretRows()('push'),
    dashboard: async () => current,
    commits: () => 0,
    quietChats: async () => new Set(),
    instances: async () => [],
    link: { forward: () => ({ url: 'https://lead.example.com', headers: {} }), sender: () => '' },
    fetch: (async (_url: string | URL | Request, init?: RequestInit) => {
      forwarded.push(JSON.parse(String(init?.body)).title);

      return new Response(null, { status: 202 });
    }) as typeof fetch,
  });

  setSystemTime(new Date('2026-11-01T12:00:00Z'));
  await push.start();
  setSystemTime(new Date('2026-11-01T12:15:00Z'));
  push.presence({ page: 'desk-page-01', desktopFocused: true });
  await push.fire();
  expect(forwarded).toEqual([]);

  setSystemTime(new Date('2026-11-01T12:45:00Z'));
  push.presence({ page: 'desk-page-01', desktopFocused: false });
  await push.fire();
  expect(forwarded).toEqual(['Planning in 15 min']);
});

it('a reminder held while the leader is away fires late once this instance is made lead', async () => {
  const forwarded: string[] = [];
  let reads = 0;
  let held = { todos: true, events: false, away: true };

  const current = (): Dashboard => ({
    tickets: [],
    chats: [],
    todos: [
      {
        id: 'todo-12345678-1234-4234-8234-123456789abc',
        revision: 0,
        title: 'Water the plants',
        notes: '',
        dueAt: '2026-11-01T12:05:00.000Z',
        createdAt: '2026-11-01T09:00:00.000Z',
        updatedAt: '2026-11-01T09:00:00.000Z',
      },
    ],
    reminderNotices: { events: true, todos: true, homeAssistant: true, held },
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    archivedTickets: 0,
    doneTodos: 0,
    capabilities: { worktrees: false, chrome: false },
  });

  const push = fakePush({
    row: createMemorySecretRows()('push'),
    dashboard: async () => {
      reads++;

      return current();
    },
    commits: () => 0,
    quietChats: async () => new Set(),
    instances: async () => [],
    link: {
      forward: () => ({ url: 'https://lead.example.com', headers: {} }),
      sender: () => '',
      held: () => held,
    },
    fetch: (async (_url: string | URL | Request, init?: RequestInit) => {
      forwarded.push(String(init?.body));

      return new Response(null, { status: 202 });
    }) as typeof fetch,
  });

  setSystemTime(new Date('2026-11-01T12:00:00Z'));
  await push.start();
  setSystemTime(new Date('2026-11-01T12:05:00Z'));
  await push.fire();
  expect(forwarded).toEqual([]);

  // Long past the to-do's notice, with no commit since, this instance is made lead.
  setSystemTime(new Date('2026-11-01T13:00:00Z'));
  await push.fire();
  expect(reads).toBe(2);

  held = { todos: false, events: false, away: false };
  await push.fire();
  expect(reads).toBe(3);
  expect(forwarded.map((body) => JSON.parse(body).title)).toEqual(['Water the plants is due']);
});
