import { afterEach, expect, it, setSystemTime } from 'bun:test';

import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { LinkedNow } from '@visor/shared/link/link';
import type { Needs } from '@visor/shared/needs-you/needs-you-rows';
import { ApnsRelayRequestSchema } from '@visor/shared/notifications/push';
import type {
  AgentPaneActivity,
  ApnsRelayRequest,
  LinkedActivity,
  PushCleared,
  RelayedNotice,
  ShownNotice,
} from '@visor/shared/notifications/push';
import { eventually } from '@visor/testing/eventually.fixture';

import { createMemorySecretRows } from '~/server/database/secret-rows';
import { fakeInterval } from '~/server/interval.fixture';

import { parseSubscription } from './config';
import { AWAY } from './desk';
import type { DeskLook } from './desk';
import { collapseIdFor, signRuns } from './envelope';
import { envelopeKey, openEnvelope } from './envelope.fixture';
import { createPushService, parsePushCleared, parseShownNotice } from './service';
import type { NoticeListener } from './state';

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

const AT_MAC: DeskLook = { active: true, rex: false };

const WITH_REX: DeskLook = { active: true, rex: true };

const desktopApp = (push: { listen: (listener: NoticeListener) => () => void }) => {
  const shown: string[] = [];
  const withdrawn: string[] = [];

  const close = push.listen({
    desktop: true,
    show: (notice) => {
      shown.push(notice.path);

      return true;
    },
    withdraw: (ids) => withdrawn.push(...ids),
  });

  return { shown, withdrawn, close };
};

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const close of cleanups.splice(0)) close();

  setSystemTime();
});

type PushOptions = Parameters<typeof createPushService>[0];

type Link = PushOptions['link'];

const UNLINKED: Link = {
  forward: () => undefined,
  forwardNotice: async () => {},
  held: () => ({ todos: false, events: false, away: false }),
  askLeader: async () => {},
  now: async () => [],
  desks: async () => [],
  desktops: async () => [],
  clearElsewhere: async () => {},
  self: () => undefined,
};

type Read = 'commits' | 'agentPanes' | 'needs' | 'externalCalendars';

type FakeOptions = Omit<PushOptions, Read | 'link'> &
  Partial<Pick<PushOptions, Read>> & { link?: Partial<Link> };

const fakePush = ({ link, ...options }: FakeOptions) => {
  let commits = 0;

  const push = fakeInterval(
    createPushService({
      commits: () => commits++,
      agentPanes: () => undefined,
      needs: async () => ({ rows: [], loading: true }),
      externalCalendars: async () => false,
      ...options,
      link: { ...UNLINKED, ...link },
    }),
  );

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
      p256dh: Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString(
        'base64url',
      ),
      auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url'),
    },
  };
};

const setup = (
  instances = [{ name: 'MacBook', url: 'https://pi-mac.example.com' }],
  link?: Partial<Link>,
) => {
  const posted: { url: string; headers: Headers; body: string }[] = [];
  let status = 201;
  let desk = AWAY;
  let current: Dashboard = {
    tickets: [],
    chats: [chat('running')],
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    doneTodos: 0,
    capabilities: { chrome: false },
  };

  const push = fakePush({
    row: createMemorySecretRows()('push'),
    dashboard: async () => current,
    quietChats: async () => new Set(),
    instances: async () => instances,
    ...(link ? { link } : {}),
    desk: async () => desk,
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
    seat: (look = AWAY) => {
      desk = look;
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
  expect(push.settings().devices).toHaveLength(1);

  respond(410);
  finish();
  await push.fire();

  expect(posted.map((request) => request.url)).toEqual(['https://web.push.apple.com/device-1']);
  expect(posted[0]?.headers.get('content-encoding')).toBe('aes128gcm');
  expect(push.settings().devices).toHaveLength(0);
});

it('pushes nothing about a chat someone has in view', async () => {
  const { push, posted, finish } = setup();

  await push.start();
  await push.subscribe({
    subscription: await browserSubscription('https://web.push.apple.com/device-1'),
    origin: 'https://pi.example.com',
  });

  push.presence({ page: 'phone-page-1', conversation: 'chat-1' });
  finish();
  await push.fire();
  push.presence({ page: 'phone-page-1' });
  await push.fire();

  expect(posted).toEqual([]);
});

it('tells one terminal, the one in front or else the newest, and none once the app shows it', async () => {
  const { push } = setup();
  const told: string[] = [];
  const reply = { title: 'Morning', body: 'Replied', path: '/chat/c', tag: 'c' };

  for (const terminal of ['terminal-1', 'terminal-2']) {
    push.listen({
      desktop: false,
      terminal,
      show: () => told.push(terminal) > 0,
      withdraw: () => {},
    });
  }

  await push.start();
  await push.announce(reply);
  expect(told).toEqual(['terminal-2']);

  push.presence({ page: 'terminal-1', conversation: 'chat-other' });
  await push.announce(reply);
  expect(told).toEqual(['terminal-2', 'terminal-1']);

  push.presence({ page: 'browser-1', alerts: true });
  await push.announce(reply);
  push.presence({ page: 'browser-1' });

  const desktop = desktopApp(push);

  await push.announce(reply);
  expect(desktop.shown).toEqual(['/chat/c']);
  expect(told).toHaveLength(2);
});

it('tells the terminal that can ring, and one that has yet to say it is in front', async () => {
  const { push } = setup();
  const told: string[] = [];

  for (const terminal of ['terminal-1', 'terminal-2']) {
    push.listen({
      desktop: false,
      terminal,
      show: () => told.push(terminal) > 0,
      withdraw: () => {},
    });
  }

  const reply = { title: 'Morning', body: 'Replied', path: '/chat/c', tag: 'c' };

  push.presence({ page: 'terminal-1' });
  await push.start();
  await push.announce(reply);
  expect(told).toEqual(['terminal-1', 'terminal-2']);

  push.presence({ page: 'terminal-2', conversation: 'chat-other' });
  await push.announce(reply);
  expect(told.slice(2)).toEqual(['terminal-2']);
});

it('tells other devices about a reply once the terminal that had the chat in view is gone', async () => {
  const { push, posted, finish } = setup();

  const listen = (terminal: string) =>
    push.listen({ desktop: false, terminal, show: () => true, withdraw: () => {} });

  await push.start();
  await push.subscribe({
    subscription: await browserSubscription('https://web.push.apple.com/device-1'),
    origin: 'https://pi.example.com',
  });

  const dropped = listen('terminal-1');

  push.presence({ page: 'terminal-1', conversation: 'chat-1' });

  const close = listen('terminal-1');

  dropped();
  expect(push.viewing('chat-1')).toBe(true);

  close();
  finish();
  await push.fire();

  expect(posted.map(({ url }) => url)).toEqual(['https://web.push.apple.com/device-1']);
});

it("refuses subscriptions that don't point at a browser push service", async () => {
  for (const endpoint of ['http://web.push.apple.com/x', 'https://evil.example.com/push']) {
    const subscription = await browserSubscription(endpoint);

    expect(() => parseSubscription({ subscription, origin: 'https://pi.example.com' })).toThrow(
      'push subscription',
    );
  }
});

it('sends notices to the leading linked instance, which sends them on for linked senders only', async () => {
  const hub = setup(undefined, { forward: () => undefined });

  const forwarded: RelayedNotice[] = [];

  const mac = setup([], {
    forward: () => 'https://visor-tower.example.com',
    forwardNotice: async (notice) => {
      forwarded.push(notice);
    },
  });

  await hub.push.start();
  await mac.push.start();
  expect(mac.push.settings().forward).toBe('https://visor-tower.example.com');

  mac.finish();
  await mac.push.fire();
  expect(forwarded).toHaveLength(1);

  const notice = forwarded[0];

  await hub.push.subscribe({
    subscription: await browserSubscription('https://fcm.googleapis.com/fcm/send/phone'),
    origin: 'https://visor-tower.example.com',
  });

  expect(await hub.push.relay('https://stranger.example.com', notice)).toBe(false);
  expect(await hub.push.relay('https://pi-mac.example.com', notice)).toBe(true);
  expect(hub.posted.map((request) => request.url)).toEqual([
    'https://fcm.googleapis.com/fcm/send/phone',
  ]);
});

it('stops polling when closed while still starting, and says why a start failed', async () => {
  let polls = 0;

  const push = fakePush({
    row: createMemorySecretRows()('push'),
    link: { forward: () => 'https://visor-tower.example.com' },
    dashboard: async () => {
      polls++;

      return {
        tickets: [],
        chats: [],
        jira: { enabled: false, baseline: false },
        archivedCount: 0,
        doneTodos: 0,
        capabilities: { chrome: false },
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
      read: async () => {
        throw new Error('Locked.');
      },
    },
    dashboard: async () => {
      throw new Error('Unused.');
    },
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
    doneTodos: 0,
    capabilities: { chrome: false },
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
    link: { forward: () => 'https://lead.example.com' },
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
        doneTodos: 0,
        capabilities: { chrome: false },
      };
    },
    commits: () => 0,
    quietChats: async () => new Set(),
    externalCalendars: async () => external,
    instances: async () => [],
    link: { forward: () => 'https://lead.example.com' },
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
    doneTodos: 0,
    capabilities: { chrome: false },
  };

  const push = fakePush({
    row: createMemorySecretRows()('push'),
    dashboard: async () => current,
    commits: () => commits,
    quietChats: async () => new Set(),
    instances: async () => [],
    link: {
      forward: () => 'https://lead.example.com',
      forwardNotice: async (notice) => {
        forwarded.push(JSON.stringify(notice));
      },
    },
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

it('notifies once as an event’s lead time comes and a todo comes due, with no commit between', async () => {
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
    doneTodos: 0,
    capabilities: { chrome: false },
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
    link: {
      forward: () => 'https://lead.example.com',
      forwardNotice: async (notice) => {
        forwarded.push(JSON.stringify(notice));
      },
    },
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

const STANDUP_TAG = 'event:home-assistant:calendar.work|standup|1:2026-11-01T12:30:00.000Z';

const standupPush = async (row = createMemorySecretRows()('push')) => {
  const read: NonNullable<Dashboard['upcoming']> = {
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
  };

  let upcoming = read;

  const push = fakePush({
    row,
    dashboard: async () => ({
      tickets: [],
      chats: [],
      upcoming,
      jira: { enabled: false, baseline: false },
      archivedCount: 0,
      doneTodos: 0,
      capabilities: { chrome: false },
    }),
    commits: () => 0,
    externalCalendars: async () => true,
    quietChats: async () => new Set(),
    instances: async () => [],
  });

  const desktop = desktopApp(push);

  return {
    push,
    desktop,
    row,
    at: async (time: string, next: Partial<typeof read> = read) => {
      setSystemTime(new Date(`2026-11-01T${time}Z`));
      upcoming = { events: [], home: [], ...next };
      await push.fire();
    },
  };
};

it('keeps an event’s reminder while its calendar can’t be read, until the event has started', async () => {
  const { push, desktop, at } = await standupPush();

  setSystemTime(new Date('2026-11-01T12:00:00Z'));
  await push.start();
  await at('12:15:00');
  expect(desktop.shown).toHaveLength(1);

  await at('12:17:00', { homeError: 'down' });
  await at('12:19:00', { reading: true });
  expect(desktop.withdrawn).toEqual([]);

  await at('12:21:00');
  expect(desktop.shown).toHaveLength(1);

  await at('12:36:00', { homeError: 'down' });
  expect(desktop.withdrawn).toEqual([STANDUP_TAG]);
});

it('takes back an event’s reminder once its calendar no longer has it, though another can’t be read', async () => {
  const { push, desktop, at } = await standupPush();

  setSystemTime(new Date('2026-11-01T12:00:00Z'));
  await push.start();
  await at('12:15:00');
  await at('12:17:00', { googleError: 'down' });

  expect(desktop.withdrawn).toEqual([STANDUP_TAG]);
});

it('sends an event’s reminder once across a restart that finds its calendar still loading', async () => {
  const before = await standupPush();

  setSystemTime(new Date('2026-11-01T12:00:00Z'));
  await before.push.start();
  await before.at('12:15:00');
  before.push.close();

  const after = await standupPush(before.row);

  await after.at('12:16:00', { reading: true });
  await after.push.start();
  await after.at('12:19:00');

  expect(after.desktop).toMatchObject({ shown: [], withdrawn: [] });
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
    doneTodos: 0,
    capabilities: { chrome: false },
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
      forward: () => 'https://lead.example.com',
      forwardNotice: async (notice) => {
        forwarded.push(JSON.stringify(notice));
      },
      held: () => held,
    },
  });

  setSystemTime(new Date('2026-11-01T12:00:00Z'));
  await push.start();
  setSystemTime(new Date('2026-11-01T12:05:00Z'));
  await push.fire();
  expect(forwarded).toEqual([]);

  setSystemTime(new Date('2026-11-01T13:00:00Z'));
  await push.fire();
  expect(reads).toBe(2);

  held = { todos: false, events: false, away: false };
  await push.fire();
  expect(reads).toBe(3);
  expect(forwarded.map((body) => JSON.parse(body).title)).toEqual(['Water the plants is due']);
});

it('a synced reminder coming due asks once whether the leader answers, holds up no poll meanwhile, and waits here when it does not', async () => {
  const forwarded: string[] = [];
  let asked = 0;
  let held = { todos: true, events: false, away: false };

  const push = fakePush({
    row: createMemorySecretRows()('push'),
    dashboard: async (): Promise<Dashboard> => ({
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
      doneTodos: 0,
      capabilities: { chrome: false },
    }),
    quietChats: async () => new Set(),
    instances: async () => [],
    link: {
      forward: () => 'https://lead.example.com',
      forwardNotice: async (notice) => {
        forwarded.push(notice.title);
      },
      held: () => held,
      askLeader: async () => {
        asked += 1;
        held = { ...held, away: true };
        await new Promise(() => {});
      },
    },
  });

  setSystemTime(new Date('2026-11-01T12:00:00Z'));
  await push.start();
  expect(asked).toBe(0);

  setSystemTime(new Date('2026-11-01T12:05:00Z'));
  await push.fire();
  await push.fire();
  expect(asked).toBe(1);

  setSystemTime(new Date('2026-11-01T13:00:00Z'));
  held = { todos: false, events: false, away: false };
  await push.fire();
  expect(forwarded).toEqual(['Water the plants is due']);
});

const phoneToken = 'ab'.repeat(32);

const stampedCredential = (token: string, issued: number) => {
  const stamp = Buffer.alloc(4);

  stamp.writeUInt32BE(Math.floor(issued / 1000));

  return Buffer.concat([stamp, Buffer.from(token.slice(0, 56), 'hex')]).toString('base64url');
};

const credentialOf = (token: string) =>
  stampedCredential(token, Date.parse('2100-01-01T00:00:00Z'));

const phoneOf = (token: string, environment: 'development' | 'production') => ({
  token,
  environment,
  relayCredential: credentialOf(token),
});

const opened = (request: ApnsRelayRequest | undefined, pushKey: string) =>
  request?.type === 'alert' ? openEnvelope(request.enc, envelopeKey(pushKey)) : undefined;

const staged = (status: Ticket['status'], stage: string): Ticket => ({
  ...chat(status),
  key: 'PROJ-7',
  kind: 'coding',
  summary: 'Add phone pushes',
  stage,
  stages: [
    { id: 'plan', name: 'Plan' },
    { id: 'implement', name: 'Implement' },
    { id: 'review', name: 'Review' },
  ],
});

const fakeApnsRelay = () => {
  const requests: ApnsRelayRequest[] = [];
  const browsers: string[] = [];
  const waiters: ((request: ApnsRelayRequest) => void)[] = [];

  type Answer = { status: number; reason?: string } | Response;

  let reply: (request: ApnsRelayRequest) => Answer = () => ({ status: 200 });

  return {
    requests,
    activities: () => requests.filter((request) => request.type === 'liveactivity'),
    browsers,
    answer: (next: (request: ApnsRelayRequest) => Answer) => {
      reply = next;
    },
    nextRequest: () =>
      new Promise<ApnsRelayRequest>((resolve) => {
        waiters.push(resolve);
      }),
    fetch: (async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      if (!url.startsWith('https://visor-push.example.com')) {
        browsers.push(url);

        return new Response(null, { status: 201 });
      }

      const request = ApnsRelayRequestSchema.parse(
        JSON.parse(typeof init?.body === 'string' ? init.body : '{}'),
      );

      requests.push(request);
      waiters.shift()?.(request);

      const answer = reply(request);

      return answer instanceof Response ? answer : Response.json(answer);
    }) as typeof fetch,
  };
};

type NeedsRead = PushOptions['needs'];

const phones = async (
  tickets: Ticket[] = [],
  chats: Ticket[] = [chat('running')],
  link?: Partial<Link>,
  needs?: NeedsRead,
) => {
  const apns = fakeApnsRelay();
  const row = createMemorySecretRows()('push');
  let desk = AWAY;
  let commits = 0;
  let current: Dashboard = {
    tickets,
    chats,
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    doneTodos: 0,
    capabilities: { chrome: false },
  };

  const push = fakePush({
    row,
    dashboard: async () => current,
    commits: () => commits,
    quietChats: async () => new Set(),
    instances: async () => [{ name: 'MacBook', url: 'https://pi-mac.example.com' }],
    ...(link ? { link } : {}),
    ...(needs ? { needs } : {}),
    desk: async () => desk,
    apnsRelayUrl: 'https://visor-push.example.com',
    fetch: apns.fetch,
  });

  await push.start();
  await push.setApnsEnabled(true);

  return {
    push,
    apns,
    row,
    seat: (look = AWAY) => {
      desk = look;
    },
    show: (next: Partial<Dashboard>) => {
      current = { ...current, ...next };
      commits += 1;
    },
  };
};

it('sends each notice to iPhones with its actions and conversation, sealed with that phone’s key, and forgets one Apple says is gone', async () => {
  const { push, apns, show } = await phones();

  setSystemTime(new Date('2026-11-27T12:00:00Z'));

  const { pushKey } = await push.registerPhone(phoneOf(phoneToken.toUpperCase(), 'development'));

  expect(push.settings()).toMatchObject({
    devices: [{ kind: 'phone' }],
    apns: true,
    relayUrl: 'https://visor-push.example.com',
  });

  show({ chats: [{ ...chat('approval') }] });
  await push.fire();

  expect(apns.requests).toHaveLength(1);
  expect(apns.requests[0]).toMatchObject({
    environment: 'development',
    token: phoneToken,
    credential: credentialOf(phoneToken),
    type: 'alert',
    collapseId: collapseIdFor('chat-1', pushKey),
  });
  expect(opened(apns.requests[0], pushKey)).toEqual({
    title: 'Morning briefing',
    body: 'Waiting for approval',
    threadId: 'chat-1',
    category: 'VISOR_APPROVAL',
    key: 'chat-1',
    stage: 'research',
    path: '/chat/chat-1',
    id: 'chat-1',
    exp: Date.parse('2026-11-28T12:00:00Z') / 1000,
  });

  apns.answer(() => ({ status: 410, reason: 'Unregistered' }));
  show({ chats: [chat('running')] });
  await push.fire();
  show({ chats: [chat('waiting')] });
  await push.fire();

  expect(apns.requests).toHaveLength(2);
  expect(push.settings().devices).toHaveLength(0);
});

const needRows = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ id: `need-${index}` }) as Needs['rows'][number]);

it('badges the app icon with the Needs you count, on each alert and silently when only the count moves', async () => {
  let needs = { rows: needRows(1), loading: false };
  const { push, apns, show } = await phones([], [chat('running')], undefined, async () => needs);
  const { pushKey } = await push.registerPhone(phoneOf(phoneToken, 'production'));

  show({ chats: [chat('approval')] });
  await push.fire();

  expect(apns.requests).toHaveLength(1);
  expect(opened(apns.requests[0], pushKey)).toMatchObject({ badge: 1 });

  needs = { rows: needRows(3), loading: false };
  show({ tickets: [staged('running', 'plan')] });
  await push.fire();

  const quiet = apns.requests.slice(1);

  expect(quiet).toHaveLength(1);
  expect(quiet[0]).toMatchObject({ type: 'background', token: phoneToken });
  expect(
    quiet[0]?.type === 'background' && quiet[0].enc
      ? openEnvelope(quiet[0].enc, envelopeKey(pushKey))
      : undefined,
  ).toMatchObject({ badge: 3 });

  show({ tickets: [staged('running', 'implement')] });
  await push.fire();
  needs = { rows: needRows(0), loading: true };
  show({ tickets: [staged('running', 'review')] });
  await push.fire();

  expect(apns.requests).toHaveLength(2);
});

it('still sends an alert, without a badge, when Needs you can’t be read', async () => {
  const { push, apns, show } = await phones([], [chat('running')], undefined, async () => {
    throw new Error('Needs you not available during startup.');
  });

  const { pushKey } = await push.registerPhone(phoneOf(phoneToken, 'production'));

  show({ chats: [chat('approval')] });
  await push.fire();

  expect(apns.requests).toHaveLength(1);
  expect(opened(apns.requests[0], pushKey)).not.toHaveProperty('badge');
});

it('gives each phone its own key, kept as it registers again, and seals each phone’s alert with its own', async () => {
  const { push, apns, row, show } = await phones();
  const other = 'cd'.repeat(32);
  const first = await push.registerPhone(phoneOf(phoneToken, 'production'));
  const second = await push.registerPhone(phoneOf(other, 'production'));

  expect(Buffer.from(first.pushKey, 'base64url')).toHaveLength(32);
  expect(second.pushKey).not.toBe(first.pushKey);
  expect(
    push
      .settings()
      .devices.map(({ id }) => id)
      .toSorted(),
  ).toEqual([first.device, second.device].toSorted());

  const again = { ...phoneOf(phoneToken, 'production'), relayCredential: 'n'.repeat(43) };

  expect(await push.registerPhone(again)).toEqual(first);
  expect(await row.read()).toMatchObject({
    apnsDevices: [{ token: other }, { token: phoneToken, relayCredential: 'n'.repeat(43) }],
  });

  show({ chats: [chat('waiting')] });
  await push.fire();

  const keys = { [phoneToken]: first.pushKey, [other]: second.pushKey };

  expect(apns.requests.map((request) => request.token).toSorted()).toEqual([phoneToken, other]);

  for (const request of apns.requests) {
    expect(opened(request, keys[request.token] ?? '')).toMatchObject({
      category: 'VISOR_FINISHED',
      key: 'chat-1',
      path: '/chat/chat-1',
    });
    expect(() =>
      opened(request, keys[request.token === other ? phoneToken : other] ?? ''),
    ).toThrow();
  }

  expect(apns.requests.find(({ token }) => token === phoneToken)?.credential).toBe('n'.repeat(43));
});

it('forgets a phone stored before the relay gave out credentials, which it would refuse', async () => {
  const row = createMemorySecretRows()('push');

  await row.write({
    apnsEnabled: true,
    apnsDevices: [
      {
        token: phoneToken,
        environment: 'production',
        pushKey: Buffer.alloc(32, 1).toString('base64url'),
        registeredAt: '2026-11-27T12:00:00.000Z',
      },
    ],
  });

  const push = fakePush({
    row,
    dashboard: async () => ({
      tickets: [],
      chats: [],
      jira: { enabled: false, baseline: false },
      archivedCount: 0,
      doneTodos: 0,
      capabilities: { chrome: false },
    }),
    quietChats: async () => new Set(),
    instances: async () => [],
    apnsRelayUrl: 'https://visor-push.example.com',
    fetch: fakeApnsRelay().fetch,
  });

  await push.start();

  expect(push.settings().devices).toEqual([]);
});

it('asks a phone to attest again once the relay refuses its credential, until it brings a new one', async () => {
  const { push, apns, row, show } = await phones();
  const { pushKey, device } = await push.registerPhone(phoneOf(phoneToken, 'production'));

  apns.answer(() => Response.json({ error: 'No credential.' }, { status: 401 }));
  show({ chats: [chat('waiting')] });
  await push.fire();

  expect(apns.requests).toHaveLength(1);
  expect(push.settings().devices).toHaveLength(1);
  expect(await row.read()).toMatchObject({ apnsDevices: [{ credentialRefused: true }] });

  expect(await push.registerPhone(phoneOf(phoneToken, 'production'))).toEqual({
    pushKey,
    device,
    attest: true,
  });
  expect(await push.registerPhone(phoneOf(phoneToken, 'production'))).toEqual({
    pushKey,
    device,
    attest: true,
  });

  const renewed = { ...phoneOf(phoneToken, 'production'), relayCredential: 'n'.repeat(43) };

  expect(await push.registerPhone(renewed)).toEqual({ pushKey, device });
  expect(await push.registerPhone(renewed)).toEqual({ pushKey, device });

  expect(JSON.stringify(await row.read())).not.toContain('credentialRefused');

  apns.answer(() => ({ status: 200 }));
  show({ chats: [chat('running')] });
  await push.fire();
  show({ chats: [chat('waiting')] });
  await push.fire();

  expect(apns.requests.at(-1)?.credential).toBe('n'.repeat(43));
});

it('stops asking a phone to attest again once the relay takes the same credential, as after a secret is put back', async () => {
  const { push, apns, row, show } = await phones();
  const { pushKey, device } = await push.registerPhone(phoneOf(phoneToken, 'production'));

  apns.answer(() => Response.json({ error: 'No credential.' }, { status: 401 }));
  show({ chats: [chat('waiting')] });
  await push.fire();

  expect(await push.registerPhone(phoneOf(phoneToken, 'production'))).toEqual({
    pushKey,
    device,
    attest: true,
  });

  apns.answer(() => ({ status: 200 }));
  show({ chats: [chat('running')] });
  await push.fire();
  show({ chats: [chat('waiting')] });
  await push.fire();

  expect(JSON.stringify(await row.read())).not.toContain('credentialRefused');
  expect(await push.registerPhone(phoneOf(phoneToken, 'production'))).toEqual({ pushKey, device });
});

it('masks what looks like a secret in a notice on its way to phones, here and from a linked instance', async () => {
  const signed = 'https://pi-mac.example.com';
  const secret = 'ghp_0123456789abcdefghijABCDEFGHIJ';

  const { push, apns } = await phones([], [chat('running')], {
    forward: () => undefined,
  });

  const { pushKey } = await push.registerPhone(phoneOf(phoneToken, 'production'));

  const notice = {
    title: `Claude needs approval · token=${secret}`,
    body: `$ deploy --with ${secret} --now`,
    path: '/rex/session-1/block-2',
    tag: 'rex:block-2',
    category: 'VISOR_REX_APPROVAL' as const,
  };

  const own = apns.nextRequest();

  await push.announce(notice);

  expect(opened(await own, pushKey)).toMatchObject({
    title: 'Claude needs approval · token=[REDACTED]',
    body: '$ deploy --with [REDACTED] --now',
  });

  expect(await push.relay(signed, notice)).toBe(true);
  expect(opened(apns.requests[1], pushKey)).toMatchObject({
    title: 'MacBook · Claude needs approval · token=[REDACTED]',
    body: '$ deploy --with [REDACTED] --now',
  });
});

it('masks what looks like a secret in a notice it forwards to the instance that leads', async () => {
  const forwarded: RelayedNotice[] = [];

  const mac = setup([], {
    forward: () => 'https://visor-tower.example.com',
    forwardNotice: async (notice) => {
      forwarded.push(notice);
    },
  });

  await mac.push.start();
  mac.finish();
  await mac.push.announce({
    title: 'Link request',
    body: 'password=hunter2hunter2',
    path: '/settings/instances',
    tag: 'link',
  });
  await mac.push.fire();

  expect(forwarded.map(({ body }) => body)).toEqual(['password=[REDACTED]', 'Replied']);
});

it('sends a terminal notice to phones only, since no browser has a page for it', async () => {
  const signed = 'https://pi-mac.example.com';

  const { push, apns } = await phones([], [chat('running')], {
    forward: () => undefined,
  });

  const { pushKey } = await push.registerPhone(phoneOf(phoneToken, 'production'));

  await push.subscribe({
    subscription: await browserSubscription('https://fcm.googleapis.com/fcm/send/browser'),
    origin: 'https://visor-tower.example.com',
  });

  const rex = {
    title: 'Claude needs approval',
    body: '$ bun run test',
    path: '/rex/session-1/block-2',
    tag: 'rex:block-2',
    category: 'VISOR_REX_APPROVAL' as const,
  };

  const toPhone = apns.nextRequest();

  await push.announce(rex);
  expect(opened(await toPhone, pushKey)).toMatchObject({ path: rex.path });
  expect(await push.relay(signed, rex)).toBe(true);
  expect(apns.requests).toHaveLength(2);
  expect(apns.browsers).toEqual([]);

  expect(await push.relay(signed, { ...rex, path: '/chat/chat-9', category: undefined })).toBe(
    true,
  );
  expect(apns.browsers).toEqual(['https://fcm.googleapis.com/fcm/send/browser']);
});

it('keeps every notice off phones and browsers while the desktop app shows it at this Mac, and sends again once the owner is away', async () => {
  const { push, apns, seat } = await phones();

  const { pushKey } = await push.registerPhone(phoneOf(phoneToken, 'production'));

  await push.subscribe({
    subscription: await browserSubscription('https://fcm.googleapis.com/fcm/send/browser'),
    origin: 'https://visor-tower.example.com',
  });

  const reply = { title: 'Morning briefing', body: 'Replied', path: '/chat/chat-9' };
  const prompt = { title: 'Link with Tower?', body: 'Open Settings', path: '/settings/instances' };

  seat(AT_MAC);

  const desktop = desktopApp(push);

  await push.announce({ ...reply, tag: 'reply' });
  await push.announce({ ...prompt, tag: 'link' });
  seat();

  const away = apns.nextRequest();

  await push.announce({ ...reply, tag: 'away' });

  expect((await away).collapseId).toBe(collapseIdFor('away', pushKey));
  expect(apns.requests).toHaveLength(1);
  expect(apns.browsers).toHaveLength(1);
  expect(desktop.shown).toEqual(['/chat/chat-9', '/settings/instances', '/chat/chat-9']);
});

it('sends notices while the owner is at this Mac with no desktop app listening', async () => {
  const { push, apns, seat } = await phones();

  const { pushKey } = await push.registerPhone(phoneOf(phoneToken, 'production'));

  seat(WITH_REX);

  const sent = apns.nextRequest();

  await push.announce({
    title: 'Morning briefing',
    body: 'Replied',
    path: '/chat/chat-9',
    tag: 'b',
  });

  expect((await sent).collapseId).toBe(collapseIdFor('b', pushKey));
});

it('holds a Rex notice back only while Rex is open on this Mac the owner is at, and never shows it on the desktop app', async () => {
  const { push, apns, seat } = await phones();

  await push.registerPhone(phoneOf(phoneToken, 'production'));

  const desktop = desktopApp(push);
  const rex = { title: 'Claude is done', body: 'All green', path: '/rex/s/b', tag: 'rex:b' };

  seat(WITH_REX);
  await push.announce(rex);
  seat(AT_MAC);

  const sent = apns.nextRequest();

  await push.announce(rex);
  await sent;

  expect(apns.requests).toHaveLength(1);
  expect(desktop.shown).toEqual([]);
});

it('shows a linked instance’s notice here and hands it on, keeping it off phones only for a Mac that took it with the owner at it', async () => {
  const handed: [string, string | undefined][] = [];
  let told: string[] = ['MacBook Air'];

  const { push, apns } = await phones([], [chat('running')], {
    forward: () => undefined,
    desktops: async (notice, except) => {
      handed.push([notice.path, except]);

      return told;
    },
  });

  await push.registerPhone(phoneOf(phoneToken, 'production'));

  const desktop = desktopApp(push);
  const mac = 'https://pi-mac.example.com';
  const reply = { title: 'Morning', body: 'Replied', path: '/chat/c', tag: 'c' };

  expect(await push.relay(mac, reply)).toBe(true);
  expect(apns.requests).toHaveLength(0);

  told = [];
  expect(await push.relay(mac, reply)).toBe(true);
  expect(apns.requests).toHaveLength(1);

  expect(await push.relay(mac, { ...reply, told: true })).toBe(true);
  expect(apns.requests).toHaveLength(1);

  expect(await push.relay(mac, { title: 'Done', body: 'Green', path: '/rex/s/b', tag: 'r' })).toBe(
    true,
  );
  expect(apns.requests).toHaveLength(2);

  expect(desktop.shown).toEqual(['/chat/c', '/chat/c', '/chat/c']);
  expect(handed).toEqual([
    ['/chat/c', mac],
    ['/chat/c', mac],
    ['/chat/c', mac],
  ]);
});

it('sends to phones when the desktop app here couldn’t take the notice', async () => {
  const { push, apns, seat } = await phones();

  await push.registerPhone(phoneOf(phoneToken, 'production'));
  seat(AT_MAC);
  push.listen({ desktop: true, show: () => false, withdraw: () => {} });

  const sent = apns.nextRequest();

  await push.announce({ title: 'Morning', body: 'Replied', path: '/chat/c', tag: 'c' });
  await sent;

  expect(apns.requests).toHaveLength(1);
});

it('tells the leader it showed a notice only while its desktop app took it and the owner is at this Mac', async () => {
  const { push, seat } = await phones();
  const reply = { title: 'Morning', body: 'Replied', path: '/chat/c', tag: 'c' };

  const fromTower = {
    ...reply,
    instance: { url: 'https://visor-tower.example.com', name: 'Tower' },
  };

  expect(await push.showLinked(fromTower)).toEqual({ told: false });

  const desktop = desktopApp(push);

  expect(await push.showLinked(fromTower)).toEqual({ told: false });
  seat(AT_MAC);
  expect(await push.showLinked(fromTower)).toEqual({ told: true });
  expect(await push.showLinked(reply)).toEqual({ told: false });
  expect(() => parseShownNotice({ ...reply, path: 'https://evil.invalid' })).toThrow();

  expect(desktop.shown).toEqual(['/chat/c', '/chat/c']);
});

it('keeps its own notice off phones only once a linked Mac took it, as the leader', async () => {
  let told: string[] = ['MacBook'];

  const { push, apns } = await phones([], [chat('running')], {
    forward: () => undefined,
    desktops: async () => told,
  });

  await push.registerPhone(phoneOf(phoneToken, 'production'));
  await push.announce({ title: 'Morning', body: 'Replied', path: '/chat/c', tag: 'c' });
  await push.fire();
  expect(apns.requests).toEqual([]);

  told = [];

  const sent = apns.nextRequest();

  await push.announce({ title: 'Morning', body: 'Replied', path: '/chat/c', tag: 'd' });
  await sent;
});

it('forwards a notice its desktop app showed, saying so, but not one Rex here tells', async () => {
  const forwarded: RelayedNotice[] = [];
  const handed: ShownNotice[] = [];

  const { push, seat } = setup(undefined, {
    forward: () => 'https://visor-tower.example.com',
    forwardNotice: async (notice) => {
      forwarded.push(notice);
    },
    desktops: async (notice) => {
      handed.push(notice);

      return [];
    },
  });

  const sent = async (count: number) => {
    await push.fire();
    await Promise.resolve();
    expect(forwarded).toHaveLength(count);
  };

  await push.start();
  seat(WITH_REX);
  desktopApp(push);
  await push.announce({ title: 'Morning', body: 'Replied', path: '/chat/c', tag: 'c' });
  await sent(1);
  await push.announce({ title: 'Done', body: 'All green', path: '/rex/s/b', tag: 'r' });
  await sent(1);

  expect(forwarded[0]).toMatchObject({ path: '/chat/c', told: true });
  expect(handed).toEqual([]);
});

it('reads its dashboard as the leader while only a linked Mac’s desktop app listens, and not while none does', async () => {
  const handed: string[] = [];
  let visor = true;
  let reads = 0;
  let chats = [chat('running')];

  const push = fakePush({
    row: createMemorySecretRows()('push'),
    dashboard: async () => {
      reads += 1;

      return {
        tickets: [],
        chats,
        jira: { enabled: false, baseline: false },
        archivedCount: 0,
        doneTodos: 0,
        capabilities: { chrome: false },
      };
    },
    quietChats: async () => new Set(),
    instances: async () => [],
    link: {
      forward: () => undefined,
      desks: async () => [{ instance: 'MacBook', active: false, visor }],
      desktops: async (notice) => {
        handed.push(notice.path);

        return [];
      },
    },
  });

  await push.start();
  chats = [chat('waiting')];
  await push.fire();
  expect(handed).toEqual(['/chat/chat-1']);

  visor = false;

  const before = reads;

  await push.fire();
  expect(reads).toBe(before);
});

it('limits how many notices one linked instance has sent on each minute', async () => {
  const mac = 'https://pi-mac.example.com';
  const tower = 'https://tower.example.com';
  const apns = fakeApnsRelay();

  const push = fakePush({
    row: createMemorySecretRows()('push'),
    dashboard: async () => ({
      tickets: [],
      chats: [],
      jira: { enabled: false, baseline: false },
      archivedCount: 0,
      doneTodos: 0,
      capabilities: { chrome: false },
    }),
    quietChats: async () => new Set(),
    instances: async () => [
      { name: 'MacBook', url: 'https://pi-mac.example.com' },
      { name: 'Tower', url: 'https://tower.example.com' },
    ],
    link: {
      forward: () => undefined,
    },
    apnsRelayUrl: 'https://visor-push.example.com',
    fetch: apns.fetch,
  });

  setSystemTime(new Date('2026-11-27T12:00:00Z'));
  await push.start();
  await push.setApnsEnabled(true);
  await push.registerPhone(phoneOf(phoneToken, 'production'));

  const notice = (tag: string) => ({ title: 'Done', body: 'Ready', path: '/chat/chat-1', tag });

  for (let sent = 0; sent < 30; sent++) {
    expect(await push.relay(mac, notice(`n${sent}`))).toBe(true);
  }

  await expect(push.relay(mac, notice('flood'))).rejects.toMatchObject({ status: 503 });
  expect(apns.requests).toHaveLength(30);

  expect(await push.relay(tower, notice('other'))).toBe(true);

  setSystemTime(new Date('2026-11-27T12:01:01Z'));
  expect(await push.relay(mac, notice('later'))).toBe(true);
  expect(apns.requests).toHaveLength(32);
});

it('lists the browsers and phones without their tokens, and stops sending to one the owner removes or that signs out', async () => {
  const { push, apns, row, show } = await phones([], [chat('running')]);
  const other = 'cd'.repeat(32);

  setSystemTime(new Date('2026-11-27T12:00:00Z'));
  await push.registerPhone(phoneOf(phoneToken, 'production'));
  await push.registerPhone(phoneOf(other, 'production'));
  await push.registerActivity({ token: '12'.repeat(80), device: phoneToken });
  await push.registerActivityStart({ token: 'ef'.repeat(40), device: other });
  await push.subscribe({
    subscription: await browserSubscription('https://fcm.googleapis.com/fcm/send/browser'),
    origin: 'https://visor-tower.example.com',
  });

  const { devices } = push.settings();
  const id = expect.stringMatching(/^[\da-f]{16}$/);
  const addedAt = '2026-11-27T12:00:00.000Z';

  expect(devices).toEqual([
    { id, kind: 'browser', service: 'fcm.googleapis.com', addedAt },
    { id, kind: 'phone', addedAt },
    { id, kind: 'phone', addedAt },
  ]);
  expect(JSON.stringify(devices)).not.toMatch(/abab|cdcd|fcm\/send/);

  const [browser, phone] = devices;

  expect((await push.removeDevice(phone?.id ?? '')).devices).toHaveLength(2);
  expect(await row.read()).toMatchObject({
    apnsDevices: [{ token: other }],
    activities: [],
    activityStarts: [{ device: other }],
  });

  await push.unregisterPhone(other.toUpperCase());
  expect(await row.read()).toMatchObject({ apnsDevices: [], activityStarts: [] });

  expect((await push.removeDevice(browser?.id ?? '')).devices).toEqual([]);

  show({ chats: [chat('waiting')] });
  await push.fire();

  expect(apns.requests).toEqual([]);
  expect(apns.browsers).toEqual([]);
});

it('keeps notices about the conversation in view, or ticket news while the desktop app shows it at this Mac, off iPhones', async () => {
  const { push, apns, show, seat } = await phones([staged('running', 'plan')], [chat('running')]);

  await push.registerPhone(phoneOf(phoneToken, 'production'));

  push.presence({ page: 'ios-0123456789abcdef', conversation: 'chat-1' });
  show({ chats: [chat('waiting')] });
  await push.fire();

  push.presence({ page: 'ios-0123456789abcdef' });
  seat(AT_MAC);
  desktopApp(push);
  show({ tickets: [{ ...staged('blocked', 'plan'), blocker: 'Which branch?' }] });
  await push.fire();

  expect(apns.requests).toEqual([]);
});

it('persists the iPhone notifications opt-in toggle and sends nothing while off', async () => {
  const apns = fakeApnsRelay();
  const row = createMemorySecretRows()('push');

  const push = fakePush({
    row,
    dashboard: async () => ({
      tickets: [],
      chats: [],
      jira: { enabled: false, baseline: false },
      archivedCount: 0,
      doneTodos: 0,
      capabilities: { chrome: false },
    }),
    quietChats: async () => new Set(),
    instances: async () => [],
    apnsRelayUrl: 'https://visor-push.example.com',
    fetch: apns.fetch,
  });

  await push.start();
  await push.registerPhone(phoneOf(phoneToken, 'development'));
  expect(push.settings()).toMatchObject({
    apns: false,
    relayUrl: 'https://visor-push.example.com',
  });

  await push.announce({ title: 'Quiet', body: 'Off by default', path: '/chat/c1', tag: 'c1' });
  expect(apns.requests).toHaveLength(0);

  expect(await push.setApnsEnabled(true)).toMatchObject({
    apns: true,
    relayUrl: 'https://visor-push.example.com',
  });
  expect(await row.read()).toMatchObject({ apnsEnabled: true });

  const delivered = apns.nextRequest();

  await push.announce({
    title: 'Antigravity has a question · visor',
    body: 'Deploy now?\n1. Yes\n2. No',
    path: '/rex/s1/b1',
    tag: 'rex:b1',
    category: 'VISOR_REX_QUESTION_2',
  });
  await delivered;
  expect(apns.requests).toHaveLength(1);
  expect(apns.requests[0]).toMatchObject({
    token: phoneToken,
    environment: 'development',
    type: 'alert',
    collapseId: expect.stringMatching(/^[\w-]{43}$/),
  });

  expect(await push.setApnsEnabled(false)).toMatchObject({
    apns: false,
    relayUrl: 'https://visor-push.example.com',
  });
  expect(await row.read()).toMatchObject({ apnsEnabled: false });
});

const run = (status: 'running' | 'approval' | 'completed', stage: string, stageIndex: number) => ({
  key: 'PROJ-7',
  title: 'Add phone pushes',
  stage,
  stageId: stage.toLowerCase(),
  stageIndex,
  stageCount: 3,
  status,
  startedAt: Date.parse('2026-01-01T00:00:00.000Z') / 1000,
  mac: expect.stringMatching(/^[\w-]{22}$/),
});

it('updates the Live Activity as a run moves, keeps it while it waits on the owner, and ends it after', async () => {
  const { push, apns, show } = await phones([staged('running', 'plan')], []);
  const token = 'cd'.repeat(80);
  const { pushKey } = await push.registerPhone(phoneOf(phoneToken, 'development'));

  setSystemTime(new Date('2026-11-20T12:00:00Z'));
  await push.fire();
  await push.registerActivity({ token, device: phoneToken, environment: 'development' });

  setSystemTime(new Date('2026-11-20T12:05:00Z'));
  show({ tickets: [staged('running', 'implement')] });
  await push.fire();
  await push.fire();

  expect(apns.requests).toHaveLength(1);
  expect(apns.requests[0]).toMatchObject({
    type: 'liveactivity',
    token,
    device: phoneToken,
    credential: credentialOf(phoneToken),
    environment: 'development',
  });
  expect(apns.activities()[0]?.payload).toEqual({
    aps: {
      timestamp: Date.parse('2026-11-20T12:05:00Z') / 1000,
      event: 'update',
      'content-state': {
        runs: [run('running', 'Implement', 1)],
        running: 1,
        needs: 0,
        detail: 'Implement',
      },
    },
  });

  const shown = apns.activities()[0]?.payload.aps['content-state'];

  expect(shown?.runs[0]?.mac).toBe(shown && signRuns(shown, pushKey).runs[0]?.mac);

  setSystemTime(new Date('2026-11-20T12:10:00Z'));
  show({ tickets: [{ ...staged('approval', 'implement'), results: [] }] });
  await push.fire();

  expect(apns.requests.map((request) => request.type)).toEqual([
    'liveactivity',
    'alert',
    'liveactivity',
  ]);
  expect(apns.activities()[1]?.payload).toEqual({
    aps: {
      timestamp: Date.parse('2026-11-20T12:10:00Z') / 1000,
      event: 'update',
      'content-state': {
        runs: [run('approval', 'Implement', 1)],
        running: 0,
        needs: 1,
        detail: 'Waiting for approval',
      },
    },
  });

  setSystemTime(new Date('2026-11-20T12:15:00Z'));
  show({ tickets: [staged('completed', 'review')] });
  await push.fire();

  expect(apns.activities()[2]?.payload).toEqual({
    aps: {
      timestamp: Date.parse('2026-11-20T12:15:00Z') / 1000,
      event: 'end',
      'content-state': {
        runs: [run('completed', 'Implement', 1)],
        running: 0,
        needs: 0,
        detail: 'Finished',
      },
      'dismissal-date': Date.parse('2026-11-20T12:30:00Z') / 1000,
    },
  });

  show({ tickets: [staged('running', 'review')] });
  await push.fire();
  expect(apns.activities()).toHaveLength(3);
});

it('sends a Live Activity’s end again while the relay can’t be reached, but not one Apple refuses', async () => {
  const { push, apns, row, show } = await phones([staged('running', 'plan')], []);

  setSystemTime(new Date('2026-11-20T12:00:00Z'));
  await push.registerPhone(phoneOf(phoneToken, 'development'));
  await push.registerActivity({ token: 'cd'.repeat(80), device: phoneToken });
  await push.fire();

  const ends = () => liveEvents(apns).filter((event) => event === 'end').length;

  apns.answer(() => new Response(null, { status: 503 }));
  show({ tickets: [staged('completed', 'review')] });
  await push.fire();
  await push.fire();
  expect(ends()).toBe(1);

  apns.answer(() => ({ status: 403, reason: 'TopicDisallowed' }));
  setSystemTime(new Date('2026-11-20T12:00:31Z'));
  await push.fire();
  expect(ends()).toBe(2);

  setSystemTime(new Date('2026-11-20T13:01:00Z'));
  await push.fire();
  expect(ends()).toBe(2);
  expect(await row.read()).toMatchObject({ activities: [] });
});

it('keeps a Live Activity to end later while its phone, credential or rate limit holds the push up', async () => {
  const { push, apns, row, show } = await phones([staged('completed', 'review')], []);
  const token = 'cd'.repeat(80);
  const kept = { activities: [{ token }] };

  const look = async () => {
    show({});
    await push.fire();
  };

  await push.registerActivity({ token, device: phoneToken });
  await look();
  expect(apns.activities()).toEqual([]);
  expect(await row.read()).toMatchObject(kept);

  await push.registerPhone(phoneOf(phoneToken, 'development'));

  for (const answer of [
    Response.json({ error: 'No credential.' }, { status: 401 }),
    Response.json({ error: 'Too many pushes.' }, { status: 429 }),
    { status: 429, reason: 'TooManyRequests' },
    { status: 403, reason: 'ExpiredProviderToken' },
  ]) {
    apns.answer(() => answer);
    await look();
    expect(await row.read()).toMatchObject(kept);
  }

  apns.answer(() => ({ status: 200 }));
  await look();
  expect(liveEvents(apns)).toEqual(['end', 'end', 'end', 'end', 'end']);
  expect(await row.read()).toMatchObject({ activities: [] });
});

it('keeps a Live Activity it started going on a waiting run after its first update can’t be sent', async () => {
  const { push, apns, show } = await phones([staged('waiting', 'plan')], []);

  await push.registerPhone(phoneOf(phoneToken, 'development'));
  await push.registerActivityStart({ token: 'ef'.repeat(40), device: phoneToken });
  await push.fire();

  setSystemTime(new Date('2026-11-20T12:00:00Z'));
  show({ tickets: [staged('running', 'implement')] });
  await push.fire();

  apns.answer(() => new Response(null, { status: 503 }));
  show({ tickets: [staged('approval', 'implement')] });
  await push.registerActivity({ token: '12'.repeat(80), device: phoneToken });
  await push.fire();

  apns.answer(() => ({ status: 200 }));
  setSystemTime(new Date('2026-11-20T12:00:31Z'));
  await push.fire();

  expect(liveEvents(apns)).toEqual(['start', 'update', 'update']);
  expect(apns.activities()[2]?.payload.aps['content-state']).toMatchObject({
    runs: [{ key: 'PROJ-7', status: 'approval' }],
    needs: 1,
  });
});

it("starts a Live Activity in its own phone's environment when another phone registered since", async () => {
  const { push, apns, show } = await phones([staged('waiting', 'plan')], []);

  await push.registerPhone(phoneOf(phoneToken, 'development'));
  await push.registerPhone(phoneOf('cd'.repeat(32), 'production'));
  await push.registerActivityStart({ token: 'ef'.repeat(40), device: phoneToken });
  await push.fire();

  show({ tickets: [staged('running', 'implement')] });
  await push.fire();

  expect(apns.activities().map((request) => request.environment)).toEqual(['development']);
});

it('starts a Live Activity with the push-to-start token when work begins running without one', async () => {
  const { push, apns, show } = await phones([staged('waiting', 'plan')], []);

  await push.registerPhone(phoneOf(phoneToken, 'development'));
  await push.registerActivityStart({ token: 'ef'.repeat(40), device: phoneToken });
  await push.fire();

  setSystemTime(new Date('2026-11-20T12:00:00Z'));
  show({ tickets: [staged('running', 'implement')] });
  await push.fire();

  const starts = apns.activities();

  expect(starts).toHaveLength(1);
  expect(starts[0]?.environment).toBe('development');
  expect(starts[0]?.payload).toEqual({
    aps: {
      timestamp: Date.parse('2026-11-20T12:00:00Z') / 1000,
      event: 'start',
      'content-state': {
        runs: [
          {
            ...run('running', 'Implement', 1),
            startedAt: Date.parse('2026-11-20T12:00:00Z') / 1000,
          },
        ],
        running: 1,
        needs: 0,
        detail: 'Implement',
      },
      'attributes-type': 'VisorActivityAttributes',
      attributes: {},
      alert: { title: 'Add phone pushes', body: 'Implement' },
    },
  });

  await push.registerActivity({ token: '12'.repeat(80), device: phoneToken });
  await push.fire();
  show({ tickets: [staged('running', 'review')] });
  await push.fire();

  const live = apns.activities();

  expect(live.map((request) => request.payload.aps.event)).toEqual(['start', 'update']);
  expect(live[1]?.payload.aps['content-state'].runs[0]?.startedAt).toBe(
    Date.parse('2026-11-20T12:00:00Z') / 1000,
  );
});

const liveEvents = (apns: ReturnType<typeof fakeApnsRelay>) =>
  apns.activities().map((request) => request.payload.aps.event);

it('tells the leader how each run here shows in its Live Activity, leaving whether the owner is at a Mac to the leader', async () => {
  const { push, seat } = await phones();

  const dashboard: Dashboard = {
    tickets: [staged('running', 'plan')],
    chats: [{ ...chat('running'), key: 'chat-beat', origin: 'heartbeat' }],
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    doneTodos: 0,
    capabilities: { chrome: false },
  };

  const away = await push.linkedActivities(dashboard);
  const [key] = away.keys();

  push.presence({ page: 'ios-0123456789abcdef', conversation: key ?? '' });

  const viewed = await push.linkedActivities(dashboard);

  push.presence({ page: 'ios-0123456789abcdef' });
  seat(AT_MAC);

  const seated = await push.linkedActivities(dashboard);

  expect([...away.keys()]).toEqual([dashboard.tickets[0]?.key]);
  expect(away.get(key ?? '')).toMatchObject({ status: 'running', detail: 'Plan' });
  expect(away.get(key ?? '')).not.toHaveProperty('quiet');
  expect(viewed.get(key ?? '')).not.toHaveProperty('quiet');
  expect(seated.get(key ?? '')).not.toHaveProperty('quiet');
});

const M3 = { url: 'https://visor-m3.local:3141', name: 'M3' };

const m3Run = (activity: Partial<LinkedActivity> = {}) => ({
  key: 'TEST-7',
  summary: 'Port the importer',
  status: 'running' as const,
  updatedAt: '2026-11-20T11:59:00Z',
  activity: {
    title: 'Port the importer',
    stage: 'Plan',
    stageId: 'plan',
    stageIndex: 0,
    stageCount: 3,
    status: 'running' as const,
    detail: 'Reading the code',
    ...activity,
  },
});

const leading = async ({ starts = true } = {}) => {
  const apns = fakeApnsRelay();
  let linked: LinkedNow = [{ instance: M3, items: [] }];
  let desks: { instance: string; active: boolean; visor: boolean }[] = [];

  const push = fakePush({
    row: createMemorySecretRows()('push'),
    dashboard: async () => ({
      tickets: [],
      chats: [],
      jira: { enabled: false, baseline: false },
      archivedCount: 0,
      doneTodos: 0,
      capabilities: { chrome: false },
    }),
    commits: () => 0,
    quietChats: async () => new Set(),
    instances: async () => [],
    link: { forward: () => undefined, now: async () => linked, desks: async () => desks },
    apnsRelayUrl: 'https://visor-push.example.com',
    fetch: apns.fetch,
  });

  await push.start();
  await push.setApnsEnabled(true);
  await push.registerPhone(phoneOf(phoneToken, 'development'));

  if (starts) await push.registerActivityStart({ token: 'ef'.repeat(40), device: phoneToken });

  await push.fire();

  return {
    push,
    apns,
    hear: (items: LinkedNow[number]['items']) => {
      linked = [{ instance: M3, items }];
    },
    miss: () => {
      linked = [{ instance: M3, items: [], error: "M3 didn't answer." }];
    },
    seat: (next: typeof desks) => {
      desks = next;
    },
  };
};

it('starts the Live Activity when a run begins on a linked instance, naming it, though nothing changed here', async () => {
  const { push, apns, hear } = await leading();

  setSystemTime(new Date('2026-11-20T12:00:00Z'));
  hear([m3Run()]);
  await push.fire();

  expect(apns.activities().map((request) => request.payload.aps)).toEqual([
    {
      timestamp: Date.parse('2026-11-20T12:00:00Z') / 1000,
      event: 'start',
      'content-state': {
        runs: [
          {
            key: 'TEST-7',
            title: 'Port the importer',
            stage: 'Plan',
            stageId: 'plan',
            stageIndex: 0,
            stageCount: 3,
            status: 'running',
            startedAt: Date.parse('2026-11-20T12:00:00Z') / 1000,
            instance: M3,
            mac: expect.stringMatching(/^[\w-]{22}$/),
          },
        ],
        running: 1,
        needs: 0,
        detail: 'Reading the code',
      },
      'attributes-type': 'VisorActivityAttributes',
      attributes: {},
      alert: { title: 'Port the importer', body: 'Reading the code' },
    },
  ]);

  await push.registerActivity({ token: '12'.repeat(80), device: phoneToken });
  hear([m3Run({ stage: 'Implement', stageId: 'implement', stageIndex: 1 })]);
  await push.fire();

  expect(liveEvents(apns)).toEqual(['start', 'update']);
  expect(apns.activities()[1]?.payload.aps['content-state'].runs[0]).toMatchObject({
    stage: 'Implement',
    instance: M3,
  });
});

it('starts the Live Activity for a linked run that began while the owner was at that Mac, once they leave it', async () => {
  const { push, apns, hear, seat } = await leading();

  setSystemTime(new Date('2026-11-20T12:00:00Z'));
  seat([{ instance: 'M3', active: true, visor: false }]);
  hear([m3Run()]);
  await push.fire();
  expect(liveEvents(apns)).toEqual([]);

  seat([]);
  setSystemTime(new Date('2026-11-20T12:00:31Z'));
  await push.fire();

  expect(liveEvents(apns)).toEqual(['start']);
});

it('starts no Live Activity for a linked run the owner has in view on its own instance', async () => {
  const { push, apns, hear } = await leading();

  hear([m3Run({ quiet: true })]);
  await push.fire();

  expect(apns.activities()).toEqual([]);
});

it("holds a linked instance's runs through a missed call, and starts nothing when it answers again", async () => {
  const { push, apns, hear, miss } = await leading();

  await push.registerActivity({ token: '12'.repeat(80), device: phoneToken });
  hear([m3Run()]);
  await push.fire();
  miss();
  await push.fire();
  hear([m3Run()]);
  await push.fire();

  expect(liveEvents(apns)).toEqual(['update']);

  miss();
  setSystemTime(new Date(Date.now() + 3 * 60_000));
  await push.fire();

  expect(liveEvents(apns)).toEqual(['update', 'end']);
});

it('starts nothing for runs a linked instance already had going when the phone could first start an activity', async () => {
  const { push, apns, hear } = await leading({ starts: false });

  hear([m3Run()]);
  await push.fire();
  await push.registerActivityStart({ token: 'ef'.repeat(40), device: phoneToken });
  await push.fire();

  expect(apns.activities()).toEqual([]);
});

const paneRow = (): AgentPaneActivity => ({
  key: 'rex:session:00000000-0000-4000-8000-000000000001:block:00000000-0000-4000-8000-000000000002',
  title: 'Fframes promo videos',
  stage: 'Working',
  status: 'running',
  detail: 'Claude Code in fframes',
  since: '2026-11-20T11:00:00.000Z',
});

const withPanes = async () => {
  const apns = fakeApnsRelay();
  let panes: AgentPaneActivity[] | undefined;
  let desk = AWAY;

  const push = fakePush({
    row: createMemorySecretRows()('push'),
    dashboard: async () => ({
      tickets: [],
      chats: [],
      jira: { enabled: false, baseline: false },
      archivedCount: 0,
      doneTodos: 0,
      capabilities: { chrome: false },
    }),
    commits: () => 0,
    quietChats: async () => new Set(),
    instances: async () => [],
    desk: async () => desk,
    agentPanes: () => panes,
    apnsRelayUrl: 'https://visor-push.example.com',
    fetch: apns.fetch,
  });

  await push.start();
  await push.setApnsEnabled(true);
  await push.registerPhone(phoneOf(phoneToken, 'development'));
  await push.registerActivityStart({ token: 'ef'.repeat(40), device: phoneToken });
  await push.fire();

  return {
    push,
    apns,
    see: (next: AgentPaneActivity[]) => {
      panes = next;
    },
    seat: (look = AWAY) => {
      desk = look;
    },
  };
};

it('starts the Live Activity when an agent begins working in a Rex pane, and ends it once the pane goes', async () => {
  const { push, apns, see } = await withPanes();

  see([]);
  await push.fire();

  setSystemTime(new Date('2026-11-20T12:00:00Z'));
  see([paneRow()]);
  await push.fire();

  expect(apns.activities().map((request) => request.payload.aps)).toEqual([
    {
      timestamp: Date.parse('2026-11-20T12:00:00Z') / 1000,
      event: 'start',
      'content-state': {
        runs: [
          {
            key: paneRow().key,
            title: 'Fframes promo videos',
            stage: 'Working',
            stageIndex: 0,
            stageCount: 1,
            status: 'running',
            startedAt: Date.parse('2026-11-20T12:00:00Z') / 1000,
            chat: true,
            mac: expect.stringMatching(/^[\w-]{22}$/),
          },
        ],
        running: 1,
        needs: 0,
        detail: 'Claude Code in fframes',
      },
      'attributes-type': 'VisorActivityAttributes',
      attributes: {},
      alert: { title: 'Fframes promo videos', body: 'Claude Code in fframes' },
    },
  ]);

  await push.registerActivity({ token: '12'.repeat(80), device: phoneToken });
  see([]);
  await push.fire();

  expect(liveEvents(apns)).toEqual(['start', 'end']);
  expect(apns.activities()[1]?.payload.aps['content-state']).toMatchObject({
    runs: [],
    detail: 'Done',
  });
});

it('starts nothing for agents already working when Rex is first read', async () => {
  const { push, apns, see } = await withPanes();

  see([paneRow()]);
  await push.fire();

  expect(apns.activities()).toEqual([]);
});

it('starts the Live Activity for an agent that began while the owner was at the Mac, once they leave it', async () => {
  const { push, apns, see, seat } = await withPanes();

  see([]);
  await push.fire();

  setSystemTime(new Date('2026-11-20T12:00:00Z'));
  seat(AT_MAC);
  see([paneRow()]);
  await push.fire();
  seat();
  setSystemTime(new Date('2026-11-20T12:00:20Z'));
  await push.fire();
  expect(liveEvents(apns)).toEqual([]);

  setSystemTime(new Date('2026-11-20T12:00:31Z'));
  await push.fire();
  expect(liveEvents(apns)).toEqual(['start']);
});

it("keeps a run that waits on the owner in an activity the server started, before the phone's token arrives", async () => {
  const { push, apns, show } = await phones([staged('waiting', 'plan')], []);

  await push.registerPhone(phoneOf(phoneToken, 'development'));
  await push.registerActivityStart({ token: 'ef'.repeat(40), device: phoneToken });
  await push.fire();
  show({ tickets: [staged('running', 'plan')] });
  await push.fire();
  show({ tickets: [{ ...staged('approval', 'plan'), results: [] }] });
  await push.fire();
  await push.registerActivity({ token: '12'.repeat(80), device: phoneToken });
  await push.fire();

  const last = apns.activities().at(-1)?.payload.aps;

  expect(last?.event).toBe('update');
  expect(last?.['content-state'].needs).toBe(1);
});

it('sends a phone one start until its activity hands back a token, however many runs begin', async () => {
  const { push, apns, show } = await phones([staged('waiting', 'plan')], []);
  const other = { ...staged('waiting', 'plan'), key: 'PROJ-8', summary: 'Second run' };

  await push.registerPhone(phoneOf(phoneToken, 'development'));
  await push.registerActivityStart({ token: 'ef'.repeat(40), device: phoneToken });
  show({ tickets: [staged('waiting', 'plan'), other] });
  await push.fire();

  show({ tickets: [staged('running', 'plan'), other] });
  await push.fire();
  show({ tickets: [staged('running', 'plan'), { ...other, status: 'running' }] });
  await push.fire();

  expect(liveEvents(apns)).toEqual(['start']);

  await push.registerActivity({ token: '12'.repeat(80), device: phoneToken });
  await push.fire();

  expect(liveEvents(apns)).toEqual(['start', 'update']);
});

it("starts no Live Activity for the heartbeat's chat or while the owner is at a Mac, but does with the work open", async () => {
  const { push, apns, show, seat } = await phones([staged('waiting', 'plan')], [chat('waiting')]);

  await push.registerPhone(phoneOf(phoneToken, 'development'));
  await push.registerActivityStart({ token: 'ef'.repeat(40), device: phoneToken });
  await push.fire();

  show({ chats: [{ ...chat('running'), origin: 'heartbeat' }] });
  await push.fire();

  seat(AT_MAC);
  show({ tickets: [staged('running', 'implement')] });
  await push.fire();

  seat();
  push.presence({ page: 'ios-0123456789abcdef', conversation: 'PROJ-7' });
  show({ tickets: [staged('waiting', 'implement')] });
  await push.fire();
  show({ tickets: [staged('running', 'review')] });
  await push.fire();

  expect(liveEvents(apns)).toEqual(['start']);
});

it('starts the Live Activity for a run still working once the owner leaves the Mac, and keeps it when they come back', async () => {
  const { push, apns, show, seat } = await phones([staged('waiting', 'plan')], []);

  setSystemTime(new Date('2026-11-20T12:00:00Z'));
  await push.registerPhone(phoneOf(phoneToken, 'development'));
  await push.registerActivityStart({ token: 'ef'.repeat(40), device: phoneToken });
  await push.fire();

  seat(WITH_REX);
  show({ tickets: [staged('running', 'implement')] });
  await push.fire();
  seat();
  setSystemTime(new Date('2026-11-20T12:00:20Z'));
  await push.fire();
  expect(liveEvents(apns)).toEqual([]);

  setSystemTime(new Date('2026-11-20T12:00:31Z'));
  await push.fire();
  expect(liveEvents(apns)).toEqual(['start']);

  seat(AT_MAC);
  setSystemTime(new Date('2026-11-20T12:01:10Z'));
  await push.fire();
  await push.registerActivity({ token: '12'.repeat(80), device: phoneToken });
  show({ tickets: [staged('running', 'review')] });
  await push.fire();
  seat();
  setSystemTime(new Date('2026-11-20T12:02:00Z'));
  await push.fire();

  expect(liveEvents(apns)).toEqual(['start', 'update']);
});

it('starts no second Live Activity on a phone that has one when the owner leaves the Mac', async () => {
  const { push, apns, show, seat } = await phones([staged('waiting', 'plan')], []);

  const other = { ...staged('running', 'plan'), key: 'PROJ-8', summary: 'Second run' };

  setSystemTime(new Date('2026-11-20T12:00:00Z'));
  await push.registerPhone(phoneOf(phoneToken, 'development'));
  await push.registerActivityStart({ token: 'ef'.repeat(40), device: phoneToken });
  await push.fire();
  show({ tickets: [staged('running', 'plan')] });
  await push.fire();
  await push.registerActivity({ token: '12'.repeat(80), device: phoneToken });

  seat(AT_MAC);
  show({ tickets: [staged('running', 'plan'), other] });
  await push.fire();
  seat();
  setSystemTime(new Date('2026-11-20T12:00:31Z'));
  await push.fire();

  expect(liveEvents(apns)).toEqual(['start', 'update']);
});

it('stops looking at the Mac again once no held run is working', async () => {
  const apns = fakeApnsRelay();
  let desk = AT_MAC;
  let commits = 0;
  let reads = 0;
  let tickets = [staged('waiting', 'plan')];

  const push = fakePush({
    row: createMemorySecretRows()('push'),
    dashboard: async () => {
      reads += 1;

      return {
        tickets,
        chats: [],
        jira: { enabled: false, baseline: false },
        archivedCount: 0,
        doneTodos: 0,
        capabilities: { chrome: false },
      };
    },
    commits: () => commits,
    quietChats: async () => new Set(),
    instances: async () => [],
    desk: async () => desk,
    apnsRelayUrl: 'https://visor-push.example.com',
    fetch: apns.fetch,
  });

  const step = async (at: string, next?: Ticket) => {
    if (next) {
      tickets = [next];
      commits += 1;
    }

    setSystemTime(new Date(`2026-11-20T${at}Z`));
    await push.fire();
  };

  await step('12:00:00');
  await push.start();
  await push.setApnsEnabled(true);
  await push.registerPhone(phoneOf(phoneToken, 'development'));
  await push.registerActivityStart({ token: 'ef'.repeat(40), device: phoneToken });
  await step('12:00:00');
  await step('12:00:10', staged('running', 'implement'));

  const held = reads;

  await step('12:00:41');
  expect(reads).toBe(held + 1);

  await step('12:00:50', staged('approval', 'implement'));
  desk = AWAY;

  const done = reads;

  await step('12:01:30');
  await step('12:02:10');

  expect(reads).toBe(done);
  expect(liveEvents(apns)).toEqual([]);
});

const liveAps = (apns: ReturnType<typeof fakeApnsRelay>) =>
  apns.activities().map((request) => request.payload.aps);

it("starts a Live Activity for a chat's turn, and ends it at once when the reply was read", async () => {
  const { push, apns, show } = await phones([], [chat('waiting')]);

  await push.registerPhone(phoneOf(phoneToken, 'development'));
  await push.registerActivityStart({ token: 'ef'.repeat(40), device: phoneToken });
  await push.fire();

  show({ chats: [{ ...chat('running'), origin: 'cron' }] });
  await push.fire();
  await push.registerActivity({ token: '12'.repeat(80), device: phoneToken });
  show({ chats: [{ ...chat('waiting'), origin: 'cron' }] });
  await push.fire();

  expect(liveEvents(apns)).toEqual(['start', 'end']);

  const end = liveAps(apns).at(-1);

  expect(end).toMatchObject({ event: 'end', 'dismissal-date': end?.timestamp });
  expect(end?.['content-state']).toMatchObject({ runs: [] });
});

it('keeps a chat with an unread reply until the owner opens it, then ends at once', async () => {
  const { push, apns, show } = await phones([], [chat('waiting')]);

  await push.registerPhone(phoneOf(phoneToken, 'development'));
  await push.registerActivityStart({ token: 'ef'.repeat(40), device: phoneToken });
  await push.fire();

  show({ chats: [chat('running')] });
  await push.fire();
  await push.registerActivity({ token: '12'.repeat(80), device: phoneToken });
  show({ chats: [{ ...chat('waiting'), unseenCompletion: true }] });
  await push.fire();

  expect(liveEvents(apns)).toEqual(['start', 'update']);
  expect(liveAps(apns).at(-1)?.['content-state']).toMatchObject({
    runs: [{ key: 'chat-1', status: 'reply', stage: 'New reply' }],
    detail: 'New reply',
  });

  show({ chats: [chat('waiting')] });
  await push.fire();

  expect(liveEvents(apns)).toEqual(['start', 'update', 'end']);

  const end = liveAps(apns).at(-1);

  expect(end).toMatchObject({ event: 'end', 'dismissal-date': end?.timestamp });
});

it("keeps each phone's Live Activity for a conversation, and starts one only on a phone without", async () => {
  const { push, apns, show } = await phones([staged('running', 'plan')], []);
  const other = 'cd'.repeat(32);

  await push.registerPhone(phoneOf(phoneToken, 'development'));
  await push.registerPhone(phoneOf(other, 'development'));
  await push.fire();
  await push.registerActivity({ token: '12'.repeat(80), device: phoneToken });
  await push.registerActivity({ token: '34'.repeat(80), device: other });

  show({ tickets: [staged('running', 'implement')] });
  await push.fire();

  expect(liveEvents(apns)).toEqual(['update', 'update']);

  await push.registerActivityStart({ token: 'ef'.repeat(40), device: phoneToken });
  await push.registerActivityStart({ token: '56'.repeat(40), device: other });
  show({ tickets: [staged('waiting', 'implement')] });
  await push.fire();
  await push.registerActivity({ token: '78'.repeat(80), device: phoneToken });
  apns.requests.length = 0;
  show({ tickets: [staged('running', 'review')] });
  await push.fire();

  const starts = apns.activities().filter((request) => request.payload.aps.event === 'start');

  expect(starts.map((request) => request.token)).toEqual(['56'.repeat(40)]);
});

it("keeps a Live Activity token that arrives before its phone's registration, and updates it once it's in", async () => {
  const { push, apns, row, show } = await phones([staged('running', 'plan')], []);
  const token = 'cd'.repeat(80);

  await push.fire();
  await push.registerActivity({ token, device: phoneToken, environment: 'development' });
  show({ tickets: [staged('running', 'implement')] });
  await push.fire();

  expect(apns.requests).toEqual([]);
  expect(await row.read()).toMatchObject({ activities: [{ token, device: phoneToken }] });

  await push.registerPhone(phoneOf(phoneToken, 'development'));
  await push.fire();

  expect(apns.activities()).toMatchObject([
    { token, device: phoneToken, credential: credentialOf(phoneToken) },
  ]);
});

it('forgets a gone phone along with its Live Activity and push-to-start tokens', async () => {
  const { push, apns, row, show } = await phones([staged('running', 'plan')], [chat('running')]);
  const other = 'cd'.repeat(32);

  await push.registerPhone(phoneOf(phoneToken, 'production'));
  await push.registerPhone(phoneOf(other, 'production'));
  await push.registerActivity({ token: '12'.repeat(80), device: phoneToken });
  await push.registerActivity({ token: '34'.repeat(80), device: other });
  await push.registerActivityStart({ token: 'ef'.repeat(40), device: phoneToken });

  apns.answer((request) =>
    request.token === phoneToken ? { status: 410, reason: 'Unregistered' } : { status: 200 },
  );
  show({ chats: [chat('waiting')] });
  await push.fire();

  expect(await row.read()).toMatchObject({
    apnsDevices: [{ token: other }],
    activities: [{ token: '34'.repeat(80), device: other }],
    activityStarts: [],
  });
});

it('wakes a phone to renew a week-old relay credential, once a day until it sends a new one', async () => {
  const { push, apns } = await phones();
  const issued = Date.parse('2026-11-20T12:00:00Z');
  const old = stampedCredential(phoneToken, issued);
  const renewals = () => apns.requests.filter((request) => request.type === 'background');

  setSystemTime(new Date('2026-11-27T11:00:00Z'));
  await push.registerPhone({ ...phoneOf(phoneToken, 'development'), relayCredential: old });
  await push.fire();
  expect(renewals()).toEqual([]);

  setSystemTime(new Date('2026-11-27T12:00:00Z'));
  await push.fire();
  await push.fire();
  expect(renewals()).toEqual([
    { type: 'background', token: phoneToken, environment: 'development', credential: old },
  ]);
  expect(ApnsRelayRequestSchema.safeParse(renewals()[0]).success).toBe(true);

  setSystemTime(new Date('2026-11-28T11:59:00Z'));
  await push.fire();
  expect(renewals()).toHaveLength(1);

  setSystemTime(new Date('2026-11-28T12:00:00Z'));
  await push.fire();
  expect(renewals()).toHaveLength(2);

  await push.registerPhone({
    ...phoneOf(phoneToken, 'development'),
    relayCredential: stampedCredential(phoneToken, Date.parse('2026-11-28T12:00:00Z')),
  });
  setSystemTime(new Date('2026-12-04T12:00:00Z'));
  await push.fire();
  expect(renewals()).toHaveLength(2);
});

const TOWER = 'https://visor-tower.example.com';
const MAC = 'https://pi-mac.example.com';

const clearing = async (tickets: Ticket[], chats: Ticket[], needs?: NeedsRead) => {
  const elsewhere: [PushCleared, string | undefined][] = [];

  const lead = await phones(
    tickets,
    chats,
    {
      forward: () => undefined,
      self: () => TOWER,
      clearElsewhere: async (cleared, except) => {
        elsewhere.push([cleared, except]);
      },
    },
    needs,
  );

  return { ...lead, desktop: desktopApp(lead.push), elsewhere };
};

it('clears a notice everywhere once what it asked for is handled', async () => {
  const { push, show, desktop, elsewhere } = await clearing([staged('running', 'plan')], []);

  await push.fire();
  show({ tickets: [staged('approval', 'plan')] });
  await push.fire();
  expect(desktop.shown).toEqual(['/work/PROJ-7']);

  show({ tickets: [staged('running', 'implement')] });
  await push.fire();

  const [id] = desktop.withdrawn;

  expect(id).toStartWith('PROJ-7:approval');
  expect(elsewhere).toEqual([[{ notices: [{ origin: TOWER, tag: id ?? '' }] }, undefined]]);
  expect(push.cleared()).toEqual([id]);
});

it('clears a chat’s reply once the owner opens the chat on any device', async () => {
  const { push, show, desktop } = await clearing([], [chat('running')]);

  await push.fire();
  show({ chats: [chat('waiting')] });
  await push.fire();
  expect(desktop.withdrawn).toEqual([]);

  push.presence({ page: 'ios-0123456789abcdef', conversation: 'chat-1' });
  await push.fire();

  expect(desktop.withdrawn).toEqual(['chat-1']);
});

it('clears what a device dismissed, its own or a linked instance’s, and tells the others once', async () => {
  const { push, desktop, elsewhere } = await clearing([], []);

  await push.dismissed({ ids: ['chat-1', `${MAC} chat-9`], device: 'ab'.repeat(32) });

  expect(desktop.withdrawn).toEqual(['chat-1', `${MAC} chat-9`]);
  expect(elsewhere).toEqual([
    [
      {
        notices: [
          { origin: TOWER, tag: 'chat-1' },
          { origin: MAC, tag: 'chat-9' },
        ],
      },
      undefined,
    ],
  ]);
});

it('clears what another instance cleared, naming it as it shows here, and sends it nowhere back', async () => {
  const { push, desktop, elsewhere } = await clearing([], []);

  await push.clearedLinked(MAC, {
    notices: [
      { origin: MAC, tag: 'chat-9' },
      { origin: TOWER, tag: 'chat-1' },
    ],
  });

  expect(desktop.withdrawn).toEqual([`${MAC} chat-9`, 'chat-1']);
  expect(elsewhere[0]?.[1]).toBe(MAC);
  expect(() => parsePushCleared({ notices: 'all' })).toThrow();
});

it('tells each phone to take a cleared notice off its screen, sealed, but not the phone that dismissed it', async () => {
  const { push, apns } = await clearing([], []);
  const { pushKey } = await push.registerPhone(phoneOf(phoneToken, 'production'));
  const other = 'cd'.repeat(32);

  await push.registerPhone(phoneOf(other, 'production'));

  const sent = apns.nextRequest();

  await push.dismissed({ ids: ['chat-1', `${MAC} chat-9`], device: other.toUpperCase() });

  const request = await sent;

  expect(apns.requests).toHaveLength(1);
  expect(request).toMatchObject({ type: 'background', token: phoneToken });
  expect(
    request.type === 'background' && request.enc
      ? openEnvelope(request.enc, envelopeKey(pushKey))
      : undefined,
  ).toMatchObject({ cleared: ['chat-1', `${MAC} chat-9`] });
});

const background = (request: ApnsRelayRequest | undefined, pushKey: string) =>
  request?.type === 'background' && request.enc
    ? openEnvelope(request.enc, envelopeKey(pushKey))
    : undefined;

it('carries the new count on the push that clears a handled need, with no second silent push', async () => {
  let needs = { rows: needRows(0), loading: false };
  const { push, apns, show } = await clearing([staged('running', 'plan')], [], async () => needs);
  const { pushKey } = await push.registerPhone(phoneOf(phoneToken, 'production'));

  await push.fire();
  needs = { rows: needRows(1), loading: false };
  show({ tickets: [staged('approval', 'plan')] });
  await push.fire();

  const before = apns.requests.length;

  expect(apns.requests.at(-1)?.type).toBe('alert');

  needs = { rows: needRows(0), loading: false };
  show({ tickets: [staged('running', 'implement')] });
  await push.fire();

  const quiet = apns.requests.slice(before);

  expect(quiet).toHaveLength(1);
  expect(background(quiet[0], pushKey)).toMatchObject({
    cleared: [expect.stringMatching(/^PROJ-7:approval/)],
    badge: 0,
  });
});

it('tells the phone that dismissed a need only the count, and only when it moved', async () => {
  let needs = { rows: needRows(2), loading: false };
  const { push, apns } = await clearing([], [], async () => needs);
  const { pushKey } = await push.registerPhone(phoneOf(phoneToken, 'production'));
  const other = 'cd'.repeat(32);
  const second = await push.registerPhone(phoneOf(other, 'production'));

  await push.fire();

  const before = apns.requests.length;

  await push.dismissed({ ids: ['chat-1'], device: other });
  await push.fire();
  expect(apns.requests.slice(before).map((request) => request.token)).toEqual([phoneToken]);
  expect(background(apns.requests.at(-1), pushKey)).toEqual({
    cleared: ['chat-1'],
    badge: 2,
    exp: expect.any(Number),
  });

  needs = { rows: needRows(1), loading: false };
  await push.dismissed({ ids: ['chat-2'], device: other });
  await push.fire();

  const after = apns.requests.slice(before + 1);

  expect(after).toHaveLength(2);
  expect(
    background(
      after.find((request) => request.token === phoneToken),
      pushKey,
    ),
  ).toMatchObject({
    cleared: ['chat-2'],
    badge: 1,
  });
  expect(
    background(
      after.find((request) => request.token === other),
      second.pushKey,
    ),
  ).toEqual({ badge: 1, exp: expect.any(Number) });
});

it('clears a notice shown before a restart once it’s handled, and still lists what was cleared before it', async () => {
  const row = createMemorySecretRows()('push');
  let current: Dashboard = {
    tickets: [staged('running', 'plan')],
    chats: [],
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    doneTodos: 0,
    capabilities: { chrome: false },
  };

  const start = async () => {
    const push = fakePush({
      row,
      dashboard: async () => current,
      quietChats: async () => new Set(),
      instances: async () => [],
      link: { forward: () => undefined },
    });

    await push.start();

    return { push, desktop: desktopApp(push) };
  };

  const before = await start();

  await before.push.fire();
  current = { ...current, tickets: [staged('approval', 'plan')] };
  await before.push.fire();
  await before.push.dismissed({ ids: ['chat-1'] });
  before.push.close();

  const after = await start();

  current = { ...current, tickets: [staged('running', 'implement')] };
  await after.push.fire();

  expect(after.desktop.withdrawn).toEqual([expect.stringMatching(/^PROJ-7:approval/)]);
  expect(after.push.cleared()).toEqual(['chat-1', expect.stringMatching(/^PROJ-7:approval/)]);
});

const heldPush = async () => {
  const read = Promise.withResolvers<Dashboard>();
  const row = createMemorySecretRows()('push');

  const push = fakePush({
    row,
    dashboard: () => read.promise,
    quietChats: async () => new Set(),
    instances: async () => [],
    apnsRelayUrl: 'https://visor-push.example.com',
    fetch: fakeApnsRelay().fetch,
  });

  await push.start();

  const answer = () =>
    read.resolve({
      tickets: [],
      chats: [],
      jira: { enabled: false, baseline: false },
      archivedCount: 0,
      doneTodos: 0,
      capabilities: { chrome: false },
    });

  return { push, row, answer };
};

it('keeps a phone, its Live Activity and the switch when they all arrive at once', async () => {
  const { push, row, answer } = await heldPush();
  const start = { token: 'ef'.repeat(40), device: phoneToken };

  const all = Promise.all([
    push.setApnsEnabled(true),
    push.registerPhone(phoneOf(phoneToken, 'production')),
    push.registerActivityStart(start),
  ]);

  answer();
  await all;

  expect(await row.read()).toMatchObject({
    apnsEnabled: true,
    apnsDevices: [{ token: phoneToken }],
    activityStarts: [start],
  });
});

it('gives a phone that registers twice at once one key', async () => {
  const { push, answer } = await heldPush();

  const both = Promise.all([
    push.registerPhone(phoneOf(phoneToken, 'production')),
    push.registerPhone(phoneOf(phoneToken, 'production')),
  ]);

  answer();

  const [first, second] = await both;

  expect(second.pushKey).toBe(first.pushKey);
});

it('keeps both browsers that subscribe at once', async () => {
  const { push, answer } = await heldPush();
  const endpoints = ['https://web.push.apple.com/one', 'https://web.push.apple.com/two'];
  const subscriptions = await Promise.all(endpoints.map(browserSubscription));

  const both = Promise.all(
    subscriptions.map((subscription) =>
      push.subscribe(parseSubscription({ subscription, origin: 'https://visor.example.com' })),
    ),
  );

  answer();
  await both;

  expect(push.settings().devices).toHaveLength(2);
});

const chatDashboard = (status: Ticket['status']): Dashboard => ({
  tickets: [],
  chats: [chat(status)],
  jira: { enabled: false, baseline: false },
  archivedCount: 0,
  doneTodos: 0,
  capabilities: { chrome: false },
});

const finishingChat = (options: Pick<FakeOptions, 'desk'> = {}) => {
  const apns = fakeApnsRelay();
  const row = createMemorySecretRows()('push');
  const reads: ReturnType<typeof Promise.withResolvers<Dashboard>>[] = [];

  const push = fakePush({
    ...options,
    row,
    dashboard: () => {
      const read = Promise.withResolvers<Dashboard>();

      reads.push(read);

      return read.promise;
    },
    quietChats: async () => new Set(),
    instances: async () => [],
    apnsRelayUrl: 'https://visor-push.example.com',
    fetch: apns.fetch,
  });

  const answer = async (index: number, status: Ticket['status']) => {
    await eventually(() => reads.length > index);
    reads[index]?.resolve(chatDashboard(status));
  };

  return { push, apns, row, reads, answer };
};

it('tells a chat that finishes between two registrations at once', async () => {
  const { push, apns, answer } = finishingChat();

  await push.start();

  const enabled = push.setApnsEnabled(true);
  const registered = push.registerPhone(phoneOf(phoneToken, 'production'));

  await answer(0, 'running');
  await enabled;
  await answer(1, 'waiting');
  await registered;

  const polled = push.fire();

  await answer(2, 'waiting');
  await polled;

  expect(apns.requests.map(({ type }) => type)).toEqual(['alert']);
});

it('tells a chat that finishes as a phone registers during the first look after a restart', async () => {
  const before = finishingChat();
  const enabled = before.push.setApnsEnabled(true);

  await before.answer(0, 'running');
  await enabled;
  await before.push.registerPhone(phoneOf(phoneToken, 'production'));

  const looking = Promise.withResolvers<void>();
  const looked = Promise.withResolvers<typeof AWAY>();

  const after = finishingChat({
    desk: () => {
      looking.resolve();

      return looked.promise;
    },
  });

  await after.row.write(await before.row.read());

  const started = after.push.start();

  await after.answer(0, 'running');
  await looking.promise;

  const registered = after.push.registerPhone(phoneOf(phoneToken, 'production'));

  after.reads[1]?.resolve(chatDashboard('waiting'));
  await registered;
  looked.resolve(AWAY);
  await started;

  const next = after.reads.length;
  const polled = after.push.fire();

  await after.answer(next, 'waiting');
  await polled;

  expect(after.apns.requests.map(({ type }) => type)).toEqual(['alert']);
});
