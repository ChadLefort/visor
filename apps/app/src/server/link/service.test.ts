import { afterEach, expect, test, vi } from 'bun:test';

import { configure, getConfig, type LogRecord } from '@logtape/logtape';
import type { FrameChat } from '@visor/shared/frame';
import {
  LINK_ACCEPT_PATH,
  LINK_BACKEND_PATH,
  LINK_CLAIM_PATH,
  LINK_FRAME_CHAT_PATH,
  LINK_INSTANCE_HEADER,
  LINK_NOW_PATH,
  LINK_SYNC_PATH,
  type LinkedItem,
  type LinkMember,
} from '@visor/shared/link';
import type { NeedsYouItem } from '@visor/shared/needs-you';
import { WorkflowControlError } from '@visor/shared/responses';

import { hashKey } from '@/server/auth/key-hash';
import { AWAY_RETRY_MS } from '@/server/cache/away';
import { createMemorySecretRows } from '@/server/database/secret-rows';
import { fakeInterval } from '@/server/interval.fixture';

import { newKey, parseGroup, parseShared } from './config';
import { BRIEF_CALL_MS } from './peer-call';
import { createLinkService, type LinkService } from './service';

type Node = {
  failing?: Set<string>;
  invalid?: Set<string>;
  rejections: number;
  hold?: Promise<void>;
  url: string;
  service: LinkService;
  tick: () => Promise<void>;
  values: Record<string, unknown>;
  instances: LinkMember[];
  online: boolean;
  items: LinkedItem[];
  /** Its own Needs you rows; older instances share none. */
  needs?: NeedsYouItem[];
  /** The chats its wall frame would show, by key. */
  chats: Record<string, FrameChat>;
  reads: number;
  restarts: number;
  /** What it sends besides its name, like its short name; older instances send none. */
  badge?: Partial<Pick<LinkMember, 'color' | 'icon'>> & { shortName?: string };
};

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const close of cleanups.splice(0)) close();
});

// A route's refusal reaches the caller as an error response, as it does over HTTP.
const answer = async (route: () => Promise<unknown> | unknown) => {
  try {
    const reply = await route();

    return reply ? Response.json(reply) : Response.json({ error: 'No.' }, { status: 401 });
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 409 });
  }
};

const fetchFrom = (nodes: Map<string, Node>) =>
  (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const node = nodes.get(url.origin);

    // A peer that hangs is let go when the caller stops waiting, as a real request is.
    if (node?.hold)
      await Promise.race([
        node.hold,
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), {
            once: true,
          }),
        ),
      ]);

    if (!node?.online) throw new TypeError('fetch failed');

    const headers = new Headers(init?.headers);
    const body: unknown = JSON.parse(String(init?.body ?? '{}'));

    const routes: Record<string, () => Promise<unknown> | unknown> = {
      [LINK_ACCEPT_PATH]: () => node.service.accept(body),
      [LINK_SYNC_PATH]: () => node.service.receive(headers, body),
      [LINK_CLAIM_PATH]: () => node.service.claim(headers),
      [LINK_NOW_PATH]: () => node.service.nowFor(headers),
      [LINK_BACKEND_PATH]: () => node.service.backendFor(headers, body),
      [LINK_FRAME_CHAT_PATH]: async () => (await node.service.frameChatFor(headers, body))?.chat,
    };

    return answer(() => routes[url.pathname]?.());
  }) as typeof fetch;

const network = () => {
  const nodes = new Map<string, Node>();
  let clock = 1_000;

  const fetcher = fetchFrom(nodes);

  const add = async (url: string, name: string, values: Record<string, unknown> = {}) => {
    const node = {
      url,
      values: { ...values },
      instances: [],
      online: true,
      items: [],
      chats: {},
      reads: 0,
      rejections: 0,
      restarts: 0,
    } as unknown as Node;

    const store = (field: string) => ({
      read: async () => node.values[field],
      write: async (value: unknown) => {
        if (node.failing?.has(field)) throw new Error('The disk is full.');

        if (node.invalid?.has(field)) {
          node.rejections += 1;

          throw new WorkflowControlError('invalid-request', 'Not a value this takes.');
        }

        if (value === null) delete node.values[field];
        else node.values[field] = value;
      },
    });

    const service = fakeInterval(
      createLinkService({
        row: createMemorySecretRows()('link'),
        fields: {
          name: store('name'),
          keybindings: store('keybindings'),
          password: store('password'),
          appearance: store('appearance'),
        },
        backendRestart: {
          status: () => ({
            bootId: `${name}-${node.restarts}`,
            available: true,
            restarting: false,
          }),
          request: () => {
            node.restarts += 1;

            return { bootId: `${name}-${node.restarts}`, available: true, restarting: true };
          },
        },
        own: async () => ({ name, ...node.badge }),
        setInstances: async (members) => {
          node.instances = members;
        },
        issueClaim: () => `claim-for-${name}`,
        nowItems: async () => {
          node.reads += 1;

          return { items: node.items, ...(node.needs ? { needs: node.needs } : {}) };
        },
        frameChat: async (key) => node.chats[key],
        fetch: fetcher,
        now: () => (clock += 1),
      }),
    );

    node.service = service;
    node.tick = service.fire;
    cleanups.push(service.close);
    await node.service.start();
    nodes.set(url, node);

    return node;
  };

  return {
    add,
    advance: (ms = 15_000) => {
      clock += ms;
    },
  };
};

test('GitHub repository scope is not accepted as a shared preference', () => {
  expect(parseShared({ githubRepositories: { value: 'organizations', at: 1234 } })).toEqual({});
});

test('a group with a member that doesn’t read is refused whole', () => {
  const master = {
    url: 'https://visor-tower.example.com',
    name: 'Tower',
    keyHash: hashKey(newKey()),
  };

  const other = {
    url: 'https://pi-macbook.example.com',
    name: 'MacBook',
    keyHash: hashKey(newKey()),
  };

  expect(parseGroup({ master: master.url, members: [master, other], at: 1 })).toEqual({
    master: master.url,
    members: [master, other],
    at: 1,
  });
  expect(
    parseGroup({ master: master.url, members: [master, { ...other, keyHash: 'x' }], at: 1 }),
  ).toBeUndefined();
});

test('a saved member that doesn’t read is dropped and logged, and the rest stay linked', async () => {
  const key = newKey();
  const self = { url: 'https://visor-tower.example.com', name: 'Tower', keyHash: hashKey(key) };

  const other = {
    url: 'https://pi-macbook.example.com',
    name: 'MacBook',
    keyHash: hashKey(newKey()),
  };

  const broken = { url: 'https://pi-imac.example.com', name: 'iMac', keyHash: 'x' };
  const group = { master: self.url, members: [self, other, broken], at: 1 };

  const row = createMemorySecretRows({
    link: { self: self.url, key, group, shared: {}, invites: [] },
  });

  const logging = getConfig();
  const records: LogRecord[] = [];

  await configure({
    sinks: { capture: (record) => void records.push(record) },
    loggers: [
      { category: ['visor', 'link'], sinks: ['capture'], lowestLevel: 'warning' },
      { category: ['logtape', 'meta'], lowestLevel: 'warning' },
    ],
    reset: true,
  });

  try {
    const service = createLinkService({
      row: row('link'),
      fields: {},
      own: async () => ({ name: 'Tower' }),
      setInstances: async () => {},
      fetch: (async () =>
        Response.json({ error: 'Away.' }, { status: 503 })) as unknown as typeof fetch,
    });

    cleanups.push(service.close);
    await service.start();

    expect(service.view()).toMatchObject({
      linked: true,
      members: [
        { url: self.url, name: 'Tower' },
        { url: other.url, name: 'MacBook' },
      ],
    });
    expect(records.map((record) => record.properties)).toEqual([{ url: broken.url }]);
  } finally {
    if (logging) await configure({ ...logging, reset: true });
    else await configure({ sinks: {}, loggers: [], reset: true });
  }
});

test('a keyed caller is the member whose own key the call brought, with that key hashed', async () => {
  const key = newKey();
  const self = { url: 'https://visor-tower.example.com', name: 'Tower', keyHash: hashKey(key) };
  const otherKey = newKey();

  const other = {
    url: 'https://pi-macbook.example.com',
    name: 'MacBook',
    keyHash: hashKey(otherKey),
  };

  const group = { master: self.url, members: [self, other], at: 1 };

  const service = createLinkService({
    row: createMemorySecretRows({
      link: { self: self.url, key, group, shared: {}, invites: [] },
    })('link'),
    fields: {},
    own: async () => ({ name: 'Tower' }),
    setInstances: async () => {},
    fetch: (async () =>
      Response.json({ error: 'Away.' }, { status: 503 })) as unknown as typeof fetch,
  });

  cleanups.push(service.close);
  await service.start();

  const headers = (url: string, bearer: string) =>
    new Headers({ authorization: `Bearer ${bearer}`, [LINK_INSTANCE_HEADER]: url });

  expect(service.keyedCaller(headers(other.url, otherKey))).toEqual({
    url: other.url,
    keyHash: hashKey(otherKey),
  });
  expect(service.keyedCaller(headers(other.url, newKey()))).toBeUndefined();
  expect(service.keyedCaller(headers(self.url, otherKey))).toBeUndefined();
  expect(service.keyedCaller(headers('https://stranger.example.com', otherKey))).toBeUndefined();

  await service.remove({ url: other.url });

  expect(service.keyedCaller(headers(other.url, otherKey))).toBeUndefined();
});

const towerUrl = 'https://visor-tower.example.com';
const macbookUrl = 'https://pi-macbook.example.com';
const imacUrl = 'https://pi-imac.example.com';

const linkedTrio = async () => {
  const net = network();
  const tower = await net.add(towerUrl, 'Tower', { name: 'Chell', password: 'hash-1' });

  const macbook = await net.add(macbookUrl, 'MacBook', {
    name: 'Someone else',
    password: 'hash-old',
    keybindings: { 'app.sidebar': ['Mod+b'] },
  });

  const imac = await net.add(imacUrl, 'iMac');

  for (const node of [macbook, imac]) {
    const { code } = await tower.service.invite({ origin: towerUrl });

    await node.service.join({ code: code, origin: node.url });
  }

  await tower.tick();

  return { tower, macbook, imac, advance: net.advance };
};

test('backend control requires linked identity and targets only current members', async () => {
  const { tower, macbook, imac } = await linkedTrio();
  const initial = await macbook.service.backends();
  const towerBoot = initial.find(({ url }) => url === towerUrl)?.backend?.bootId;

  expect(initial).toHaveLength(3);
  expect(
    await tower.service.backendFor(new Headers(), { action: 'restart', bootId: towerBoot }),
  ).toBeUndefined();
  expect(tower.restarts).toBe(0);
  await expect(
    macbook.service.restartBackend({ url: 'https://stranger.example.test', bootId: towerBoot }),
  ).rejects.toThrow('linked instance');
  await macbook.service.restartBackend({ url: towerUrl, bootId: towerBoot });
  expect(tower.restarts).toBe(1);
  await expect(
    macbook.service.restartBackend({ url: towerUrl, bootId: towerBoot }),
  ).rejects.toThrow('changed');
  expect(tower.restarts).toBe(1);
  imac.online = false;
  expect((await macbook.service.backends()).find(({ url }) => url === imacUrl)).toEqual({
    url: imacUrl,
  });
  expect(await macbook.service.backends(macbookUrl)).toHaveLength(1);
  await macbook.service.remove({ url: imacUrl });
  await expect(macbook.service.restartBackend({ url: imacUrl, bootId: 'iMac-0' })).rejects.toThrow(
    'linked instance',
  );
});

test('joining takes the group’s settings and keeps its own where the group has none', async () => {
  const { tower, macbook, imac } = await linkedTrio();

  await macbook.tick();
  await tower.tick();

  const keys = { 'app.sidebar': ['Mod+b'] };

  expect(macbook.values).toEqual({ name: 'Chell', password: 'hash-1', keybindings: keys });
  expect(imac.values).toEqual({ name: 'Chell', password: 'hash-1', keybindings: keys });
  expect(tower.values.keybindings).toEqual(keys);
  expect(tower.instances.map((member) => member.name)).toEqual(['MacBook', 'iMac']);
  expect(imac.instances.map((member) => member.name)).toEqual(['Tower', 'MacBook']);
  expect(macbook.service.view()).toMatchObject({
    linked: true,
    self: macbookUrl,
    master: towerUrl,
  });
});

test("an instance's badge reaches the others, and a short name from older code is dropped", async () => {
  const { tower, macbook, imac } = await linkedTrio();

  // Older code still sends the short name rows no longer show.
  macbook.badge = { icon: 'apple', shortName: 'LM' };
  await macbook.tick();
  await tower.tick();
  await imac.tick();

  const seen = (node: Node) => node.instances.find((member) => member.url === macbookUrl);

  expect(seen(tower)).toEqual({ url: macbookUrl, name: 'MacBook', icon: 'apple' });
  expect(seen(imac)).toEqual({ url: macbookUrl, name: 'MacBook', icon: 'apple' });
});

test('sidebar density follows appearance between linked instances in both directions', async () => {
  const { tower, macbook, imac } = await linkedTrio();
  const appearance = { theme: 'one-dark', custom: [], sidebarDensity: 'compact' };

  macbook.values.appearance = appearance;
  await macbook.tick();
  await tower.tick();
  expect(imac.values.appearance).toEqual(appearance);
  imac.values.appearance = { ...appearance, sidebarDensity: 'comfortable' };
  await imac.tick();
  await tower.tick();
  expect(macbook.values.appearance).toEqual(imac.values.appearance);
});

test('sidebar widths follow appearance through the leader and the newest edit wins', async () => {
  const { tower, macbook, imac, advance } = await linkedTrio();

  const appearance = {
    theme: 'nord',
    custom: [],
    sidebarWidths: { navigation: 378, details: 412 },
  };

  tower.values.appearance = appearance;
  await tower.tick();
  expect(macbook.values.appearance).toEqual(appearance);
  expect(imac.values.appearance).toEqual(appearance);
  macbook.online = false;
  advance();
  imac.values.appearance = { ...appearance, sidebarWidths: { navigation: 400, details: 412 } };
  await imac.tick();
  advance();
  macbook.values.appearance = { ...appearance, sidebarWidths: { navigation: 378, details: 480 } };
  macbook.online = true;
  await macbook.tick();
  await tower.tick();
  expect(tower.values.appearance).toEqual(macbook.values.appearance);
  expect(imac.values.appearance).toEqual(macbook.values.appearance);
  expect(imac.values.appearance).toEqual({
    ...appearance,
    sidebarWidths: { navigation: 378, details: 480 },
  });
});

test('a change anywhere reaches the rest through the leader, and an invite works once', async () => {
  const { tower, macbook, imac } = await linkedTrio();

  macbook.values.keybindings = { 'app.palette': ['Mod+k'] };
  await macbook.tick();
  await tower.tick();
  expect(imac.values.keybindings).toEqual({ 'app.palette': ['Mod+k'] });

  // Putting the defaults back is a change too.
  delete imac.values.keybindings;
  await imac.tick();
  await tower.tick();
  expect(macbook.values.keybindings).toBeUndefined();

  const { code } = await tower.service.invite({ origin: towerUrl });
  const net = network();
  const stranger = await net.add('https://pi-other.example.com', 'Other');

  await expect(stranger.service.join({ code: code, origin: stranger.url })).rejects.toThrow();
});

test('with the leader away each keeps working, and the newer change wins when it’s back', async () => {
  const { tower, macbook, imac } = await linkedTrio();

  tower.online = false;
  imac.values.name = 'Chell L';
  await imac.tick();
  expect(imac.values.name).toBe('Chell L');
  macbook.values.name = 'Chell Johnson';
  await macbook.tick();

  tower.online = true;
  await imac.tick();
  await macbook.tick();
  await tower.tick();
  expect([tower.values.name, imac.values.name, macbook.values.name]).toEqual([
    'Chell Johnson',
    'Chell Johnson',
    'Chell Johnson',
  ]);
});

test('any instance can be made the leader, and a removed one stands alone again', async () => {
  const { tower, macbook, imac } = await linkedTrio();

  await imac.service.setMaster({ url: macbookUrl });
  await macbook.tick();
  expect(tower.service.view()).toMatchObject({ master: macbookUrl });
  expect(imac.service.forward()?.url).toBe(macbookUrl);
  expect(macbook.service.forward()).toBeUndefined();

  await expect(tower.service.remove({ url: macbookUrl })).rejects.toThrow('lead');
  await macbook.service.remove({ url: towerUrl });
  expect(tower.service.view()).toEqual({ linked: false });
  expect(tower.instances).toEqual([]);
  await imac.tick();
  expect(imac.instances.map((member) => member.url)).toEqual([macbookUrl]);
});

test('a linked instance signs the owner in on another, and nothing else can', async () => {
  const { tower, macbook } = await linkedTrio();

  expect(await macbook.service.signIn({ url: towerUrl })).toEqual({
    url: `${towerUrl}/api/auth/linked?claim=claim-for-Tower`,
  });
  expect(await macbook.service.signIn({ url: towerUrl, next: '/chat/chat-1' })).toEqual({
    url: `${towerUrl}/api/auth/linked?claim=claim-for-Tower&next=%2Fchat%2Fchat-1`,
  });
  expect(await macbook.service.signIn({ url: towerUrl, next: '//evil' })).toEqual({
    url: `${towerUrl}/api/auth/linked?claim=claim-for-Tower`,
  });
  expect(tower.service.claim(new Headers())).toBeUndefined();
  expect(tower.service.sender(new Headers())).toBeUndefined();
});

const active: LinkedItem = {
  key: 'chat-1',
  summary: 'Running chat',
  kind: 'chat',
  status: 'running',
  updatedAt: '2026-10-29T12:00:00Z',
};

test('only linked peers read sessions, with shared reads and offline peers saying so', async () => {
  const { tower, macbook, imac, advance } = await linkedTrio();

  tower.items = [active];
  imac.items = [{ ...active, summary: 'Other chat' }];
  expect(await tower.service.nowFor(new Headers())).toBeUndefined();
  expect(tower.reads).toBe(0);

  const [first, second] = await Promise.all([
    macbook.service.linkedNow(),
    macbook.service.linkedNow(),
  ]);

  expect(first).toEqual(second);
  expect(first.map(({ instance, items }) => [instance.url, items[0]?.summary])).toEqual([
    [towerUrl, 'Running chat'],
    [imacUrl, 'Other chat'],
  ]);
  expect(tower.reads).toBe(1);
  expect(imac.reads).toBe(1);
  imac.online = false;
  advance();
  expect(
    (await macbook.service.linkedNow()).map(({ instance, items, error }) => [
      instance.url,
      items.length,
      error,
    ]),
  ).toEqual([
    [towerUrl, 1, undefined],
    [imacUrl, 0, "pi-imac.example.com isn't answering."],
  ]);
});

test("a peer's own Needs you rows come with what it has on now, and an older one's are none", async () => {
  const { tower, macbook } = await linkedTrio();

  const review: NeedsYouItem = {
    id: 'review:example/storefront#7:review',
    kind: 'review',
    state: 'review',
    label: 'storefront#7',
    title: 'Tidy the cart',
    action: 'Review PR',
    reason: 'Requested by glados on storefront#7',
    target: { kind: 'pull', repository: 'example/storefront', number: 7 },
    pulls: ['example/storefront#7'],
  };

  tower.items = [active];
  tower.needs = [review];

  expect(
    (await macbook.service.linkedNow()).map(({ instance, items, needs }) => [
      instance.url,
      items.length,
      needs,
    ]),
  ).toEqual([
    [towerUrl, 1, [review]],
    [imacUrl, 0, undefined],
  ]);
});

const NOW_MS = 10_000;
const STEP_MS = 250;

// Lets what the fake timers just started run to its next wait.
const flush = async () => {
  for (let tick = 0; tick < 200; tick += 1) await Promise.resolve();
};

type Poll = { at: number; summary?: string; waited: boolean };

/**
 * Polls the tower's items on now at `polls` (milliseconds from the start) while it answers when
 * `up` says so and otherwise never does, as one that's unreachable, and says what each poll found
 * and whether it had to wait out the call.
 */
const drive = async (up: (at: number) => boolean, polls: number[]) => {
  const { tower, macbook, advance } = await linkedTrio();

  vi.useFakeTimers();

  const start = Date.now();
  const never = new Promise<void>(() => {});
  const found: Poll[] = [];

  // The tower answers as it is when it's asked.
  const step = async (ms: number) => {
    tower.hold = up(Date.now() - start) ? undefined : never;
    vi.advanceTimersByTime(ms);
    advance(ms);
    await flush();
  };

  tower.items = [active];

  try {
    for (const at of polls) {
      while (Date.now() - start < at) await step(Math.min(STEP_MS, at - (Date.now() - start)));

      tower.hold = up(at) ? undefined : never;

      let answer: Awaited<ReturnType<LinkService['linkedNow']>> | undefined;

      void macbook.service.linkedNow().then((value) => {
        answer = value;
      });
      await flush();

      const asked = Date.now();

      while (answer === undefined) await step(STEP_MS);

      const entry = answer.find(({ instance }) => instance.url === towerUrl);

      found.push({
        at,
        summary: entry?.items[0]?.summary,
        waited: Date.now() - asked >= BRIEF_CALL_MS,
      });
    }
  } finally {
    vi.useRealTimers();
  }

  return found;
};

const every = (ms: number, until: number) =>
  Array.from({ length: Math.floor(until / ms) + 1 }, (_, index) => index * ms);

// Whether `up` held the whole time a poll may lag it: one ask again after it came back, or the
// cache before it went.
const settled = (up: (at: number) => boolean, at: number) => {
  const lag = up(at) ? AWAY_RETRY_MS + BRIEF_CALL_MS : NOW_MS;

  for (let past = Math.max(0, at - lag); past <= at; past += STEP_MS)
    if (up(past) !== up(at)) return false;

  return true;
};

const expectRecovery = (up: (at: number) => boolean, found: Poll[], downs: number) => {
  for (const poll of found)
    if (settled(up, poll.at))
      expect({ at: poll.at, back: poll.summary !== undefined }).toEqual({
        at: poll.at,
        back: up(poll.at),
      });

  // Only a poll that finds it newly away waits out the call, once each time it goes.
  expect(found.filter(({ waited }) => waited).length).toBeLessThanOrEqual(downs);
};

const downFirst = (at: number) => at >= 40_000;

test.each([
  ['every 15 seconds', every(15_000, 180_000)],
  ['every 30 seconds', every(30_000, 180_000)],
  ['once, then after five minutes with no polls', [0, 300_000, 315_000]],
])(
  'a peer away at first shows what it has on within one ask again, polled %s',
  async (_name, polls) => {
    const found = await drive(downFirst, polls);

    expectRecovery(downFirst, found, 1);
    expect(found.at(-1)?.summary).toBe('Running chat');
  },
);

test('a peer that comes and goes is shown as it is, and a poll never waits on it twice', async () => {
  // Away, back, away, then back for good.
  const flapping = (at: number) => (at >= 40_000 && at < 100_000) || at >= 170_000;
  const found = await drive(flapping, every(15_000, 360_000));

  expectRecovery(flapping, found, 2);
  expect(found.some(({ summary }) => summary === undefined)).toBe(true);
  expect(found.at(-1)?.summary).toBe('Running chat');
});

test('a linked peer reads a chat as its frame would show it, and nobody else does', async () => {
  const { tower, macbook } = await linkedTrio();
  const chat: FrameChat = { title: 'Porch lights', running: true, messages: [] };

  tower.chats = { 'chat-1': chat };
  expect(await macbook.service.frameChatOn(towerUrl, 'chat-1')).toEqual(chat);
  // One its frame wouldn't show, an instance that isn't linked and a caller without its key.
  expect(await macbook.service.frameChatOn(towerUrl, 'chat-2')).toBeUndefined();
  expect(
    await macbook.service.frameChatOn('https://stranger.example.com', 'chat-1'),
  ).toBeUndefined();
  expect(await tower.service.frameChatFor(new Headers(), { key: 'chat-1' })).toBeUndefined();
});

test('removing a peer invalidates cached sessions immediately', async () => {
  const { tower, macbook, imac } = await linkedTrio();

  imac.items = [active];
  expect((await macbook.service.linkedNow()).some(({ instance }) => instance.url === imacUrl)).toBe(
    true,
  );
  await tower.service.remove({ url: imacUrl });
  await macbook.tick();
  expect((await macbook.service.linkedNow()).some(({ instance }) => instance.url === imacUrl)).toBe(
    false,
  );
  expect(await imac.service.linkedNow()).toEqual([]);
});

test('a value that can’t be saved is tried again, and never undoes the newer change', async () => {
  const { tower, macbook } = await linkedTrio();

  tower.values.name = 'Newer name';
  await tower.tick();

  macbook.failing = new Set(['name']);
  await macbook.tick();
  await macbook.tick();
  await tower.tick();
  // macbook couldn't save it, and its old value didn't read as a fresh edit that goes everywhere.
  expect(tower.values.name).toBe('Newer name');

  macbook.failing = undefined;
  await macbook.tick();
  expect(macbook.values.name).toBe('Newer name');
});

test('a value turned down here isn’t taken or tried again until a newer one comes', async () => {
  const { tower, macbook } = await linkedTrio();

  macbook.invalid = new Set(['name']);
  tower.values.name = 'Turned down';
  await tower.tick();
  await tower.tick();
  await macbook.tick();
  expect(macbook.rejections).toBe(1);
  expect(macbook.values.name).toBe('Chell');
  expect(tower.values.name).toBe('Turned down');

  macbook.invalid = undefined;
  tower.values.name = 'Taken';
  await tower.tick();
  expect(macbook.values.name).toBe('Taken');
});

test('a bad address doesn’t use up an invite', async () => {
  const { tower } = await linkedTrio();
  const { code } = await tower.service.invite({ origin: towerUrl });
  const { token } = JSON.parse(Buffer.from(code, 'base64url').toString()) as { token: string };

  await expect(tower.service.accept({ token, member: { url: 'not a url' } })).rejects.toThrow(
    'address',
  );

  expect(
    await tower.service.accept({
      token,
      member: { url: 'https://pi-other.example.com', name: 'Other', key: 'k'.repeat(64) },
    }),
  ).toBeDefined();
});

test('a peer that hangs doesn’t hold up anything else on this instance', async () => {
  const { tower, macbook } = await linkedTrio();
  let release = () => {};

  tower.hold = new Promise<void>((resolve) => {
    release = resolve;
  });

  const round = macbook.tick();

  // Invited while the round still waits on the peer, which only the release below ends.
  expect(await macbook.service.invite({ origin: macbookUrl })).toBeDefined();
  release();
  await round;
});
