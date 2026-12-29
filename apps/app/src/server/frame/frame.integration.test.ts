import { afterEach, describe, expect, test } from 'bun:test';
import { X509Certificate } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { FRAME_ICON_NAMES } from '@visor/frame-shared/icons/icon-names';
import {
  DEFAULT_FRAME_LAYOUT,
  FRAME_API_PATH,
  FRAME_APP_HEADER,
  FRAME_CA_HEADER,
  FRAME_COOKIE,
  FRAME_PAGE_CARDS_MAX,
  FRAME_PAGES_MAX,
  FRAME_ROUTES,
  FRAME_TABS_MAX,
  FRAME_TITLE_MAX,
  FrameEventNames,
  FrameSettingsViewSchema,
  FrameSetupSchema,
} from '@visor/frame-shared/wire/frame';
import type { FrameSetupCreated, FrameToday } from '@visor/frame-shared/wire/frame';
import {
  FRAME_APK_MAX_BYTES,
  FRAME_BUILD_HEADER,
  FRAME_SIGNER_HEADER,
  FRAME_UPDATE_EVENT,
} from '@visor/frame-shared/wire/update';
import type { Ticket } from '@visor/shared/chats/ticket';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import { RequestError } from '@visor/shared/responses';
import { PEM_MAX } from '@visor/shared/sharing/certificates';
import { eventually } from '@visor/testing/eventually.fixture';

import { createApiHandler } from '~/server/api/api';
import { createAuthFixture } from '~/server/auth/auth.fixture';
import { encodePng, paint } from '~/server/images/png.fixture';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { authorityFingerprint } from './authorities';
import { createFrameClientRoutes } from './route';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const LAN = { url: 'https://192.0.2.7:3141', fingerprint: 'AB:CD'.padEnd(95, ':EF') };

const start = async ({
  lan = true,
  immichFetch,
  vmChats = [],
}: { lan?: boolean; immichFetch?: typeof fetch; vmChats?: Ticket[] } = {}) => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-frame-api-'));

  await Bun.write(
    join(directory, 'vm-visors', 'chats.json'),
    JSON.stringify(Object.fromEntries(vmChats.map((chat) => [chat.key, chat]))),
  );

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [directory] },
    database: join(directory, 'state.sqlite'),
  };

  const auth = await createAuthFixture(config.origin);

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    owner: auth.owner,
    piForkRoot: join(directory, 'pi-exports'),
    frameLan: () => (lan ? LAN : undefined),
    ...(immichFetch ? { immichFetch } : {}),
  });

  const api = createApiHandler(app, config, auth.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await auth.close();
    await rm(directory, { recursive: true, force: true });
  });

  const request = (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);

    for (const [name, value] of [
      ['host', new URL(config.origin).host],
      ['origin', config.origin],
    ] as const) {
      if (!headers.has(name)) headers.set(name, value);
    }

    return api.fetch(new Request(`${config.origin}${path}`, { ...init, headers }));
  };

  const signIn = async () => {
    const response = await request('/api/auth/sign-in', {
      method: 'POST',
      body: JSON.stringify(auth.credentials),
    });

    return response.headers.getSetCookie()[0]?.split(';')[0] ?? '';
  };

  return { app, request, signIn };
};

type Started = Awaited<ReturnType<typeof start>>;

const json = (body: unknown) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const newSetup = async (f: Started, owner: string) => {
  const response = await f.request('/api/frame-settings/setup', {
    method: 'POST',
    headers: { cookie: owner },
  });

  expect(response.status).toBe(200);

  const created: FrameSetupCreated = await response.json();

  const setup = FrameSetupSchema.parse(
    JSON.parse(Buffer.from(created.setup, 'base64url').toString()),
  );

  expect(created).toEqual({
    setup: expect.stringMatching(/^[\w-]+$/),
    expiresAt: expect.any(Number),
    command: expect.stringMatching(
      new RegExp(`^adb shell am start -n \\S+ --es setup ${created.setup}$`),
    ),
    ca: setup.ca,
  });

  return { created, setup };
};

const setupCode = async (f: Started, owner: string) => (await newSetup(f, owner)).setup.code;

const pair = async (f: Started, owner: string) => {
  const response = await f.request('/api/frame/pair', json({ code: await setupCode(f, owner) }));

  expect(response.status).toBe(200);

  const [cookie = ''] = response.headers.getSetCookie();

  expect(cookie).toContain('HttpOnly');
  expect(cookie).toContain('Secure');
  expect(cookie).toContain('SameSite=Strict');
  expect(cookie).toContain('Path=/api/frame');

  return { cookie: cookie.split(';')[0] ?? '', device: (await response.json()) as { id: string } };
};

const shownTrust = async (f: Started, owner: string, cookie: string, ca?: string) => {
  const stream = await f.request('/api/frame/stream', {
    headers: {
      cookie,
      [FRAME_APP_HEADER]: '2.1.0',
      [FRAME_BUILD_HEADER]: '21000',
      ...(ca ? { [FRAME_CA_HEADER]: ca } : {}),
    },
  });

  const view = await f.request('/api/frame-settings', { headers: { cookie: owner } });

  await stream.body?.cancel();

  return FrameSettingsViewSchema.parse(await view.json()).devices[0]?.trust;
};

const firstSections = async (response: Response) => {
  const reader = response.body?.getReader();
  const sections = new Map<string, unknown>();
  const decoder = new TextDecoder();
  let text = '';

  while (reader && sections.size < FrameEventNames.length + 1) {
    const { done, value } = await reader.read();

    if (done) break;

    text += decoder.decode(value, { stream: true });

    for (const [, event = '', data = ''] of text.matchAll(/event: (\w+)\ndata: (.*)\n\n/g)) {
      sections.set(event, JSON.parse(data));
    }
  }

  await reader?.cancel();

  return sections;
};

describe('the frame API', () => {
  test('keeps answering a paired frame while strangers stall its pairing', async () => {
    const f = await start();
    const { cookie } = await pair(f, await f.signIn());

    const stalled = Array.from({ length: 40 }, () =>
      f.request('/api/frame/pair', {
        method: 'POST',
        body: new ReadableStream<Uint8Array>(),
      }),
    );

    expect((await Promise.race(stalled)).status).toBe(429);
    expect((await f.request('/api/frame/authorities', { headers: { cookie } })).status).toBe(200);
  });

  test('leaves out chats in VMs, which a frame can’t open or answer yet', async () => {
    const key = 'chat-11111111-1111-4111-8111-111111111111';

    const f = await start({
      vmChats: [{ ...generalTicket, key, kind: 'chat', question: 'Which one?', vm: '/work/shop' }],
    });

    const owner = await f.signIn();
    const { cookie } = await pair(f, owner);
    const listed = await f.app.dashboard();
    const chat = await f.request(`/api/frame/chats/${key}`, { headers: { cookie } });

    expect(listed.chats).toMatchObject([{ key, vm: '/work/shop' }]);
    expect(chat.status).toBe(404);
  });

  test('answers every path in FRAME_ROUTES, and no other', async () => {
    const f = await start();

    const { routes } = createFrameClientRoutes(
      f.app.frame,
      () => {
        throw new Error('Not streamed.');
      },
      async () => undefined,
    );

    const answered = new Set(
      routes
        .filter(({ method, path }) => method !== 'ALL' && !path.endsWith('*'))
        .map(({ path }) => path),
    );

    expect([...answered].sort()).toEqual(
      Object.values(FRAME_ROUTES)
        .map((path) => `${FRAME_API_PATH}${path}`)
        .sort(),
    );
  });

  test('pairs a frame once from an owner setup code', async () => {
    const f = await start();
    const owner = await f.signIn();
    const code = await setupCode(f, owner);

    expect((await f.request('/api/frame/pair', json({ code, device: 'YHK AEEZO' }))).status).toBe(
      200,
    );
    expect((await f.request('/api/frame/pair', json({ code }))).status).toBe(400);
    expect((await f.request('/api/frame/pair', json({ code: 'x'.repeat(32) }))).status).toBe(400);
    expect((await f.request('/api/frame/pair', json({ code: 'short' }))).status).toBe(400);

    const view = await f.request('/api/frame-settings', { headers: { cookie: owner } });

    expect(await view.json()).toMatchObject({
      lan: true,
      devices: [{ name: 'Wall frame', model: 'YHK AEEZO' }],
    });
  });

  test("Settings sees a frame online, its app and what it shows, while it's streaming", async () => {
    const f = await start();
    const owner = await f.signIn();
    const { cookie } = await pair(f, owner);

    const devices = async () =>
      (
        (await (await f.request('/api/frame-settings', { headers: { cookie: owner } })).json()) as {
          devices: unknown[];
        }
      ).devices;

    expect(await devices()).toMatchObject([{ online: false }]);

    const stream = await f.request('/api/frame/stream', {
      headers: { cookie, [FRAME_APP_HEADER]: '2.0.2' },
    });

    await f.request('/api/frame/showing', {
      ...json({ screen: 'home' }),
      headers: { 'content-type': 'application/json', cookie },
    });
    expect(await devices()).toMatchObject([{ online: true, app: '2.0.2', showing: 'home' }]);
    await stream.body?.cancel();

    await eventually(
      async () => !(await devices()).some((device) => (device as { online: boolean }).online),
      { message: 'The frame stayed online after letting go of its stream.' },
    );

    expect(await devices()).toMatchObject([{ online: false, app: '2.0.2' }]);
  });

  test('the setup code names the certificate authority, which any frame may fetch', async () => {
    const f = await start();
    const { setup } = await newSetup(f, await f.signIn());
    const answer = await f.request('/api/frame/authorities');
    const { authorities, keys } = await f.app.frame.authorities();
    const [authority = '', ...rest] = authorities;

    expect(await answer.json()).toEqual({ authorities, keys });
    expect(rest).toEqual([]);
    expect(authority.length).toBeLessThanOrEqual(PEM_MAX);
    expect(keys).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/)]);
    expect(new X509Certificate(authority).ca).toBe(true);
    expect(setup.ca).toBe(authorityFingerprint(authority));
  });

  test('Settings sees whether a native frame trusts the authority or one certificate', async () => {
    const f = await start();
    const owner = await f.signIn();
    const { cookie } = await pair(f, owner);
    const [authority = ''] = (await f.app.frame.authorities()).authorities;
    const trust = (ca?: string) => shownTrust(f, owner, cookie, ca);

    expect(await trust()).toBe('certificate');
    expect(await trust(`${'0'.repeat(64)},${authorityFingerprint(authority)}`)).toBe('authority');
    expect(await trust('not-a-fingerprint')).toBe('certificate');
  });

  test('hands out no certificate authority or key without LAN sharing', async () => {
    const f = await start({ lan: false });
    const answer = await f.request('/api/frame/authorities');

    expect(await answer.json()).toEqual({ authorities: [], keys: [] });
  });

  test("a frame's quick controls set the brightness Settings shows, and every frame hears it", async () => {
    const f = await start();
    const owner = await f.signIn();
    const { cookie } = await pair(f, owner);

    const set = (body: unknown, headers: Record<string, string> = { cookie }) =>
      f.request('/api/frame/brightness', {
        ...json(body),
        headers: { 'content-type': 'application/json', ...headers },
      });

    const shown = async () =>
      (
        (await (await f.request('/api/frame-settings', { headers: { cookie: owner } })).json()) as {
          brightness: unknown;
        }
      ).brightness;

    expect((await set({ day: 60, night: 3 })).status).toBe(200);
    expect(await shown()).toEqual({ day: 60, night: 3 });

    const sections = await firstSections(
      await f.request('/api/frame/stream', { headers: { cookie } }),
    );

    expect(sections.get('brightness')).toEqual({ day: 60, night: 3 });

    expect((await set({ night: 3 })).status).toBe(200);
    expect(await shown()).toEqual({ night: 3 });

    expect((await set({ day: 60, night: 3 }, {})).status).toBe(401);
    expect((await set({ day: 4, night: 3 })).status).toBe(400);
    expect((await set({ day: 101, night: 3 })).status).toBe(400);
    expect((await set({ day: 60, night: 41 })).status).toBe(400);
  });

  test('the owner renames a paired frame', async () => {
    const f = await start();
    const owner = await f.signIn();
    const { id } = (await pair(f, owner)).device;

    const rename = (name: string, cookie = owner) =>
      f.request(`/api/frame-settings/devices/${id}`, {
        ...json({ name }),
        headers: { 'content-type': 'application/json', cookie },
      });

    expect((await rename('', owner)).status).toBe(400);
    expect((await rename('Hall', '')).status).toBe(401);
    expect(await (await rename('  Hall  ')).json()).toMatchObject({ id, name: 'Hall' });
  });

  test('needs LAN sharing and the owner to make a setup code', async () => {
    const f = await start({ lan: false });
    const owner = await f.signIn();

    expect((await f.request('/api/frame-settings/setup', { method: 'POST' })).status).toBe(401);
    expect(
      (await f.request('/api/frame-settings/setup', { method: 'POST', headers: { cookie: owner } }))
        .status,
    ).toBe(503);
  });

  test("a frame's cookie reaches only the frame's routes", async () => {
    const f = await start();
    const owner = await f.signIn();
    const { cookie } = await pair(f, owner);

    for (const path of ['/api/frame-settings', '/api/dashboard', '/api/todos']) {
      expect((await f.request(path, { headers: { cookie } })).status).toBe(401);
    }

    expect((await f.request('/api/frame/stream')).status).toBe(401);
    expect((await f.request('/api/frame/needs/x', json({ action: 'done' }))).status).toBe(401);

    expect(
      (
        await f.request('/api/frame/stream', {
          headers: { cookie: `${FRAME_COOKIE}=${'a'.repeat(43)}` },
        })
      ).status,
    ).toBe(401);
    expect((await f.request('/api/frame/unknown', { headers: { cookie } })).status).toBe(404);

    expect(
      (
        await f.request('/api/frame/todos/x', {
          ...json({ done: true }),
          headers: { cookie, origin: 'https://evil.test' },
        })
      ).status,
    ).toBe(403);
  });

  test("the owner's signed-in browser opens the frame without pairing", async () => {
    const f = await start();
    const owner = await f.signIn();

    const stream = await f.request('/api/frame/stream', { headers: { cookie: owner } });

    expect(stream.status).toBe(200);
    expect(stream.headers.getSetCookie()).toEqual([]);
    expect((await firstSections(stream)).has('layout')).toBe(true);
    expect(
      (
        await f.request('/api/frame/needs/x', {
          ...json({ action: 'done' }),
          headers: { cookie: owner },
        })
      ).status,
    ).toBe(409);

    expect(
      (
        await f.request('/api/frame/needs/x', {
          ...json({ action: 'done' }),
          headers: { cookie: owner, origin: 'https://evil.test' },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await f.request('/api/frame/stream', {
          headers: { cookie: owner, 'sec-fetch-site': 'cross-site', origin: 'https://evil.test' },
        })
      ).status,
    ).toBe(403);
  });

  test('a revoked frame is refused, even beside a session that signed out', async () => {
    const f = await start();
    const owner = await f.signIn();
    const { cookie, device } = await pair(f, owner);

    await f.request(`/api/frame-settings/devices/${device.id}`, {
      method: 'DELETE',
      headers: { cookie: owner },
    });
    expect(
      (await f.request('/api/auth/sign-out', { method: 'POST', headers: { cookie: owner } }))
        .status,
    ).toBeLessThan(400);

    const both = `${cookie}; ${owner}`;

    expect((await f.request('/api/frame/stream', { headers: { cookie: both } })).status).toBe(401);
    expect((await f.request('/api/frame/stream', { headers: { cookie: owner } })).status).toBe(401);
  });

  test('streams every section, acts on a due todo, and refuses a revoked frame', async () => {
    const f = await start();
    const owner = await f.signIn();
    const { cookie, device } = await pair(f, owner);

    const created = await f.request('/api/todos', {
      ...json({ title: 'Water the plants', notes: '', dueAt: '2020-01-01T09:00:00Z' }),
      headers: { cookie: owner },
    });

    const { id } = (await created.json()) as { id: string };
    const stream = await f.request('/api/frame/stream', { headers: { cookie } });

    expect(stream.headers.get('content-type')).toBe('text/event-stream');
    expect(stream.headers.getSetCookie()[0]).toContain(`${FRAME_COOKIE}=`);

    const sections = await firstSections(stream);

    expect([...sections.keys()].toSorted()).toEqual([
      'brightness',
      'cameras',
      'history',
      'home',
      'layout',
      'night',
      'photos',
      'servers',
      'theme',
      'today',
      'voice',
      'weather',
    ]);
    expect(sections.get('weather')).toEqual({ hourly: [], daily: [] });
    expect(sections.get('servers')).toEqual({ connected: false, systems: [], containers: [] });
    expect(sections.get('theme')).toMatchObject({ id: 'one-dark', scheme: 'dark' });
    expect(sections.get('layout')).toEqual(DEFAULT_FRAME_LAYOUT);
    expect(sections.get('photos')).toEqual({ seconds: 30, order: 'album', photos: [] });
    expect(sections.get('brightness')).toEqual({ night: 5 });

    const today = sections.get('today') as FrameToday;
    const need = today.needs.find((item) => item.kind === 'todo');

    expect(today.todos.map((todo) => todo.id)).toEqual([id]);
    expect(need?.actions.map((action) => action.id)).toEqual(['done', 'dismiss']);
    expect(
      (
        await f.request(`/api/frame/needs/${need?.id}`, {
          ...json({ action: 'approve' }),
          headers: { cookie },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await f.request('/api/frame/needs/agent:gone', {
          ...json({ action: 'snooze' }),
          headers: { cookie },
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await f.request(`/api/frame/needs/${need?.id}`, {
          ...json({ action: 'done' }),
          headers: { cookie },
        })
      ).status,
    ).toBe(200);
    expect((await f.app.dashboard()).todos?.[0]?.completedAt).toBeDefined();
    expect(
      (await f.request(`/api/frame/todos/${id}`, { ...json({ done: false }), headers: { cookie } }))
        .status,
    ).toBe(200);
    expect((await f.app.dashboard()).todos?.[0]?.completedAt).toBeUndefined();

    const revoked = await f.request(`/api/frame-settings/devices/${device.id}`, {
      method: 'DELETE',
      headers: { cookie: owner },
    });

    expect(revoked.status).toBe(200);
    expect((await f.request('/api/frame/stream', { headers: { cookie } })).status).toBe(401);
  });

  test("opens no chat Today doesn't list, and never a ticket's", async () => {
    const f = await start();
    const { cookie } = await pair(f, await f.signIn());
    const unknown = '/api/frame/chats/chat-11111111-1111-4111-8111-111111111111';

    for (const [path, init] of [
      [unknown, {}],
      [`${unknown}/listen`, { method: 'POST' }],
      [`${unknown}/stop`, { method: 'POST' }],
      ['/api/frame/chats/TEST-1', {}],
      [`/api/frame/chats/${encodeURIComponent('linked~1a2b~chat-1')}`, {}],
    ] as const) {
      const response = await f.request(path, { ...init, headers: { cookie } });

      expect(response.status).toBe(404);
    }

    expect((await f.request(unknown)).status).toBe(401);
  });

  test("opens a linked instance's chat from it, and a peer that doesn't answer isn't a gone chat", async () => {
    const f = await start();
    const { cookie } = await pair(f, await f.signIn());

    const instance = {
      url: 'https://lab.example.test',
      name: 'Lab Mac',
      color: '#1e4d8c',
      icon: 'laptop',
    };

    const said = { id: 'm1', from: 'visor', text: 'It is **on**' };
    const chat = { title: 'Sync the photos', running: true, messages: [said] };
    const asked: string[] = [];
    let answer: () => Promise<typeof chat> = async () => chat;

    Object.assign(f.app.link, {
      linkedNow: async () => [{ instance, items: [] }],
      frameChatOn: async (url: string, key: string) => {
        asked.push(`${url} ${key}`);

        return answer();
      },
    });

    const key = 'linked~v6sxa1~chat-11111111-1111-4111-8111-111111111111';
    const path = `/api/frame/chats/${encodeURIComponent(key)}`;
    const opened = await f.request(path, { headers: { cookie } });

    expect(opened.status).toBe(200);
    expect(await opened.json()).toEqual({
      ...chat,
      messages: [
        {
          ...said,
          blocks: [
            {
              kind: 'paragraph',
              children: [
                { kind: 'text', text: 'It is ' },
                { kind: 'strong', children: [{ kind: 'text', text: 'on' }] },
              ],
            },
          ],
        },
      ],
      on: 'Lab Mac',
      instance: { name: 'Lab Mac', color: '#1e4d8c', ink: '#ffffff', icon: 'laptop' },
    });
    expect(asked).toEqual([`${instance.url} chat-11111111-1111-4111-8111-111111111111`]);

    answer = async () => {
      throw new RequestError('unavailable', 'lab.example.test isn’t answering.');
    };
    expect((await f.request(path, { headers: { cookie } })).status).toBe(503);
    expect(
      (await f.request(`${path}/listen`, { method: 'POST', headers: { cookie } })).status,
    ).toBe(404);
  });

  test('shows what a linked instance has on as soon as it says that changed', async () => {
    const f = await start();
    const { cookie } = await pair(f, await f.signIn());
    const instance = { url: 'https://lab.example.test', name: 'Lab Mac' };
    const told = new Set<() => void>();
    let items: object[] = [];

    Object.assign(f.app.link, {
      linkedNow: async () => [{ instance, items }],
      watchLinked: (listener: () => void) => {
        told.add(listener);

        return () => told.delete(listener);
      },
    });

    const stream = await f.request('/api/frame/stream', { headers: { cookie } });
    const reader = stream.body?.pipeThrough(new TextDecoderStream()).getReader();

    if (!reader) throw new Error('The stream has no body.');

    let text = '';

    while (!text.includes('event: today')) text += (await reader.read()).value ?? '';

    items = [
      {
        key: 'chat-sync',
        summary: 'Sync the photos',
        status: 'running',
        kind: 'chat',
        readable: true,
        updatedAt: new Date().toISOString(),
      },
    ];

    for (const tell of told) tell();

    while (!text.includes('Sync the photos')) text += (await reader.read()).value ?? '';

    await reader.cancel();
    expect(told.size).toBe(0);
  });

  test('revoking a frame ends its open stream at once, not at the next session check', async () => {
    const f = await start();
    const owner = await f.signIn();
    const { cookie, device } = await pair(f, owner);
    const stream = await f.request('/api/frame/stream', { headers: { cookie } });
    const reader = stream.body?.getReader();

    if (!reader) throw new Error('The stream has no body.');

    expect((await reader.read()).done).toBe(false);

    const revoked = await f.request(`/api/frame-settings/devices/${device.id}`, {
      method: 'DELETE',
      headers: { cookie: owner },
    });

    expect(revoked.status).toBe(200);

    let done = false;

    // oxlint-disable-next-line visor/comments -- session recheck interval is seconds, so only revoke ends it fast
    // The stream's session check is seconds away, so only the revoke can end it this soon.
    while (!done) done = (await reader.read()).done;
  });

  test("a frame reads only its source's photos, and never asks Immich for another", async () => {
    const album = '11111111-1111-4111-8111-111111111111';
    const shown = '00000000-0000-4000-8000-000000000001';
    const elsewhere = '00000000-0000-4000-8000-000000000002';
    const asked: string[] = [];
    let previews = false;

    const immichFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const { pathname } = new URL(
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      );

      asked.push(pathname);

      if (pathname === '/api/albums') {
        return Response.json([{ id: album, albumName: 'Wall', assetCount: 1 }]);
      }

      if (pathname === `/api/albums/${album}`) return Response.json({ order: 'asc' });

      if (pathname === '/api/search/metadata' && init?.method === 'POST') {
        return Response.json({ assets: { items: [{ id: shown, type: 'IMAGE' }], nextPage: null } });
      }

      if (pathname === '/api/faces') return Response.json([]);

      if (pathname.endsWith('/thumbnail')) {
        return previews
          ? new Response(encodePng(paint(4, 4, () => [40, 80, 120, 255])))
          : new Response('{}', { status: 500 });
      }

      return Response.json({});
    }) as typeof fetch;

    const f = await start({ immichFetch });
    const owner = await f.signIn();
    const headers = { 'content-type': 'application/json', cookie: owner };

    expect(
      (
        await f.request('/api/immich', {
          ...json({ url: 'http://immich.invalid:2283', key: 'k'.repeat(43) }),
          headers,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await f.request('/api/frame-settings', {
          ...json({ source: { kind: 'album', id: album } }),
          headers,
        })
      ).status,
    ).toBe(200);

    const { cookie } = await pair(f, owner);
    const photo = (id: string) => f.request(`/api/frame/photos/${id}`, { headers: { cookie } });

    expect((await photo(shown)).status).toBe(503);
    expect(asked).toContain(`/api/assets/${shown}/thumbnail`);

    previews = true;

    const served = await photo(shown);

    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toBe('image/jpeg');
    expect(
      await new Bun.Image(new Uint8Array(await served.arrayBuffer())).metadata(),
    ).toMatchObject({ format: 'jpeg', width: 4, height: 4 });

    const other = await photo(elsewhere);

    expect(other.status).toBe(404);
    expect(await other.json()).toMatchObject({
      error: 'That photo is not among the frame’s photos.',
    });
    expect(asked.some((path) => path.includes(elsewhere))).toBe(false);
  });

  test("a frame's quick controls list the photo sources and choose one for every frame", async () => {
    const album = '11111111-1111-4111-8111-111111111111';
    const inAlbum = '00000000-0000-4000-8000-000000000001';
    const newest = '00000000-0000-4000-8000-000000000002';
    const searches: unknown[] = [];

    const immichFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const { pathname } = new URL(
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      );

      if (pathname === '/api/albums') {
        return Response.json([{ id: album, albumName: 'Wall', assetCount: 1 }]);
      }

      if (pathname === '/api/search/metadata' && init?.method === 'POST') {
        const body = JSON.parse(typeof init.body === 'string' ? init.body : '') as {
          albumIds?: string[];
        };

        searches.push(body);

        return Response.json({
          assets: { items: [{ id: body.albumIds ? inAlbum : newest, type: 'IMAGE' }] },
        });
      }

      if (pathname === '/api/faces') return Response.json([]);

      if (pathname.endsWith('/thumbnail')) {
        return new Response(encodePng(paint(4, 4, () => [40, 80, 120, 255])));
      }

      return Response.json({});
    }) as typeof fetch;

    const f = await start({ immichFetch });
    const owner = await f.signIn();
    const { cookie } = await pair(f, owner);

    const choices = async (headers: Record<string, string> = { cookie }) => {
      const response = await f.request('/api/frame/photo-source', { headers });

      return { status: response.status, body: (await response.json()) as unknown };
    };

    const choose = (body: unknown, headers: Record<string, string> = { cookie }) =>
      f.request('/api/frame/photo-source', {
        ...json(body),
        headers: { 'content-type': 'application/json', ...headers },
      });

    expect((await choices()).body).toEqual({ connected: false, order: 'album', albums: [] });

    await f.request('/api/immich', {
      ...json({ url: 'http://immich.invalid:2283', key: 'k'.repeat(43) }),
      headers: { 'content-type': 'application/json', cookie: owner },
    });

    expect((await choices()).body).toEqual({
      connected: true,
      order: 'album',
      albums: [{ id: album, name: 'Wall', count: 1 }],
    });

    expect((await choose({ source: { kind: 'recent' }, order: 'shuffle' })).status).toBe(200);
    expect((await choices()).body).toMatchObject({ source: { kind: 'recent' }, order: 'shuffle' });

    const view = await f.request('/api/frame-settings', { headers: { cookie: owner } });

    expect(await view.json()).toMatchObject({
      photoOrder: 'shuffle',
      immich: { configured: true, source: { kind: 'recent' } },
    });

    const sections = await firstSections(
      await f.request('/api/frame/stream', { headers: { cookie } }),
    );

    expect(sections.get('photos')).toEqual({
      album: 'Recent photos',
      seconds: 30,
      order: 'shuffle',
      photos: [{ id: newest }],
    });
    expect(searches.at(-1)).toMatchObject({
      type: 'IMAGE',
      visibility: 'timeline',
      withDeleted: false,
      order: 'desc',
    });

    const photo = (id: string) => f.request(`/api/frame/photos/${id}`, { headers: { cookie } });

    expect((await photo(newest)).status).toBe(200);
    expect((await photo(inAlbum)).status).toBe(404);

    expect((await choose({ source: { kind: 'album', id: album } })).status).toBe(200);
    expect((await choices()).body).toMatchObject({
      source: { kind: 'album', id: album },
      order: 'shuffle',
    });

    expect((await choices({})).status).toBe(401);
    expect((await choose({ source: { kind: 'recent' } }, {})).status).toBe(401);
    expect((await choose({ source: { kind: 'favorites' } })).status).toBe(400);
    expect((await choose({ album })).status).toBe(400);
  });

  test('saves the owner settings the frame reads', async () => {
    const f = await start();
    const owner = await f.signIn();

    const saved = await f.request('/api/frame-settings', {
      ...json({
        photoSeconds: 45,
        night: { start: '23:00', end: '06:30' },
        photoOrder: 'shuffle',
      }),
      headers: { cookie: owner },
    });

    expect(await saved.json()).toMatchObject({
      photoSeconds: 45,
      night: { start: '23:00', end: '06:30' },
      photoOrder: 'shuffle',
      immich: { configured: false },
    });

    const refused = await f.request('/api/frame-settings', {
      ...json({ photoSeconds: 1 }),
      headers: { cookie: owner },
    });

    expect(refused.status).toBe(400);
  });

  test('saves a whole layout, tidied, and refuses one that does not parse', async () => {
    const f = await start();
    const owner = await f.signIn();

    const save = (body: unknown) =>
      f.request('/api/frame-settings', { ...json(body), headers: { cookie: owner } });

    const cards = [
      { id: 'a', kind: 'entity', entity: 'light.a', x: 0, y: 0, w: 4, h: 2 },
      { id: 'b', kind: 'entity', entity: 'light.b', x: 2, y: 1, w: 4, h: 2 },
    ];

    const home = { id: 'home', title: 'Home', areaChips: true, pages: [{ cards }] };
    const saved = await save({ layout: { ...DEFAULT_FRAME_LAYOUT, tabs: [home] } });

    expect((await saved.json()).layout.tabs).toEqual([
      {
        ...home,
        pages: [
          { cards: [{ id: 'a', kind: 'entity', entity: 'light.a', x: 0, y: 1, w: 4, h: 2 }] },
        ],
      },
    ]);

    const panels = await save({
      layout: { ...DEFAULT_FRAME_LAYOUT, panelOpacity: 40, panelBlur: 12 },
    });

    expect((await panels.json()).layout).toMatchObject({ panelOpacity: 40, panelBlur: 12 });

    for (const layout of [
      { ...DEFAULT_FRAME_LAYOUT, tabs: [] },
      { ...DEFAULT_FRAME_LAYOUT, scale: 'huge' },
      { ...DEFAULT_FRAME_LAYOUT, idle: [{ id: 'c', kind: 'clock', x: 16, y: 0, w: 1, h: 1 }] },
      { scale: 'standard' },
      { ...DEFAULT_FRAME_LAYOUT, panelOpacity: 101 },
      { ...DEFAULT_FRAME_LAYOUT, panelBlur: -1 },
      { ...DEFAULT_FRAME_LAYOUT, panelBlur: 4.5 },
      ...[
        [10, 30, 50, 75],
        [10, 50, 30, 75, 100],
        [0, 30, 50, 75, 100],
      ].map((steps) => ({
        ...DEFAULT_FRAME_LAYOUT,
        tabs: [{ ...home, pages: [{ cards: [{ ...cards[0], steps }] }] }],
      })),
    ]) {
      expect((await save({ layout })).status).toBe(400);
    }

    expect((await save({ pinned: ['light.a'] })).status).toBe(400);
  });

  test('saves the largest layout the schema allows, every field at its longest', async () => {
    const f = await start();
    const owner = await f.signIn();
    const icon = FRAME_ICON_NAMES.reduce((a, b) => (b.length > a.length ? b : a));
    const title = '界'.repeat(FRAME_TITLE_MAX);
    const long = (prefix: string, length: number) => prefix.padEnd(length, 'x');

    const tabs = Array.from({ length: FRAME_TABS_MAX }, (_, tab) => ({
      id: `tab-${tab}`,
      title,
      icon,
      areaChips: true,
      center: true,
      pages: Array.from({ length: FRAME_PAGES_MAX }, (_, page) => ({
        cards: Array.from({ length: FRAME_PAGE_CARDS_MAX }, (_, index) => {
          const card = `${page}-${index}-`;

          return {
            id: long(card, 64),
            kind: 'camera',
            entity: long(`camera.${card}`, 200),
            system: long(card, 64),
            x: index % 16,
            y: 1 + Math.floor(index / 16),
            w: 1,
            h: 1,
            title,
            icon,
            ring: true,
            steps: [10, 30, 50, 75, 100],
            controls: true,
          };
        }),
      })),
    }));

    const saved = await f.request('/api/frame-settings', {
      ...json({ layout: { ...DEFAULT_FRAME_LAYOUT, tabs } }),
      headers: { cookie: owner },
    });

    expect(saved.status).toBe(200);

    const { layout } = (await saved.json()) as {
      layout: { tabs: { pages: { cards: unknown[] }[] }[] };
    };

    expect(layout.tabs.flatMap((tab) => tab.pages.flatMap((page) => page.cards))).toHaveLength(
      FRAME_TABS_MAX * FRAME_PAGES_MAX * FRAME_PAGE_CARDS_MAX,
    );
  });

  test("keeps a light's own brightness steps and drops them from other cards", async () => {
    const f = await start();
    const owner = await f.signIn();
    const steps = [5, 20, 30, 60, 100];

    const tab = {
      id: 'home',
      title: 'Home',
      areaChips: false,
      pages: [
        {
          cards: [
            { id: 'a', kind: 'entity', entity: 'light.a', steps, x: 0, y: 1, w: 3, h: 2 },
            { id: 'b', kind: 'entity', entity: 'switch.b', steps, x: 3, y: 1, w: 3, h: 2 },
          ],
        },
      ],
    };

    const saved = await f.request('/api/frame-settings', {
      ...json({ layout: { ...DEFAULT_FRAME_LAYOUT, tabs: [tab] } }),
      headers: { cookie: owner },
    });

    const [card, other] = (await saved.json()).layout.tabs[0].pages[0].cards;

    expect(card.steps).toEqual(steps);
    expect(other.steps).toBeUndefined();
  });
});

describe('updating the frame app', () => {
  const FIXTURES = join(import.meta.dir, 'apk-fixtures');
  const SIGNER = '430f70e2730376c12640cc5db50c0e199fde7f728f9a35214f17b0a8d722050b';

  const apk = (name: string) => Bun.file(join(FIXTURES, name)).arrayBuffer();

  const upload = (f: Started, cookie: string, body: BodyInit) =>
    f.request('/api/frame-settings/app', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/vnd.android.package-archive' },
      body,
    });

  const view = async (f: Started, owner: string) =>
    (await (await f.request('/api/frame-settings', { headers: { cookie: owner } })).json()) as {
      app?: { versionCode: number; signer: string; sha256: string };
      devices: { id: string; build?: number; update?: { state: string; reason?: string } }[];
    };

  const stream = (f: Started, cookie: string, build: number, signer = SIGNER) =>
    f.request('/api/frame/stream', {
      headers: {
        cookie,
        [FRAME_APP_HEADER]: '0.0.5',
        [FRAME_BUILD_HEADER]: String(build),
        [FRAME_SIGNER_HEADER]: signer,
      },
    });

  const nextEvent = async (response: Response, name: string) => {
    const reader = response.body?.getReader();
    const decoder = new TextDecoder();
    let text = '';

    while (reader) {
      const { done, value } = await reader.read();

      if (done) break;

      text += decoder.decode(value, { stream: true });

      for (const [, event = '', data = ''] of text.matchAll(/event: (\w+)\ndata: (.*)\n\n/g)) {
        if (event === name) {
          await reader.cancel();

          return JSON.parse(data) as unknown;
        }
      }
    }

    return undefined;
  };

  test('takes only the frame’s own APK from the signed-in owner, and keeps it', async () => {
    const f = await start();
    const owner = await f.signIn();
    const { cookie } = await pair(f, owner);

    expect((await upload(f, '', await apk('frame.apk'))).status).toBe(401);
    expect((await upload(f, cookie, await apk('frame.apk'))).status).toBe(401);
    expect((await view(f, owner)).app).toBeUndefined();

    const saved = await upload(f, owner, await apk('frame.apk'));

    expect(saved.status).toBe(200);
    expect((await saved.json()).app).toMatchObject({
      versionCode: 7,
      versionName: '0.0.7',
      signer: SIGNER,
    });

    const other = await upload(f, owner, await apk('other.apk'));

    expect(other.status).toBe(400);
    expect((await other.json()).error).toContain('com.example.lantern');

    const text = await upload(f, owner, 'not an apk at all, only words in a file');

    expect(text.status).toBe(400);
    expect((await view(f, owner)).app).toMatchObject({ versionCode: 7, signer: SIGNER });
  });

  test('refuses an upload larger than any frame app without holding it', async () => {
    const f = await start();
    const owner = await f.signIn();
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;

    const body = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        if (sent++ > FRAME_APK_MAX_BYTES / chunk.length) controller.close();
        else controller.enqueue(chunk);
      },
    });

    const response = await upload(f, owner, body);

    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain('64 MB');
    expect((await view(f, owner)).app).toBeUndefined();
  });

  test('gives the APK only to a paired frame', async () => {
    const f = await start();
    const owner = await f.signIn();
    const { cookie, device } = await pair(f, owner);

    expect((await f.request('/api/frame/update/apk', { headers: { cookie } })).status).toBe(404);
    await upload(f, owner, await apk('frame.apk'));

    const download = await f.request('/api/frame/update/apk', { headers: { cookie } });

    expect(download.status).toBe(200);
    expect(download.headers.get('content-type')).toBe('application/vnd.android.package-archive');
    expect(download.headers.get('cache-control')).toBe('no-store');
    expect(new Uint8Array(await download.arrayBuffer())).toEqual(
      new Uint8Array(await apk('frame.apk')),
    );

    expect((await f.request('/api/frame/update/apk', { headers: { cookie: owner } })).status).toBe(
      403,
    );
    expect((await f.request('/api/frame/update/apk')).status).toBe(401);
    await f.request(`/api/frame-settings/devices/${device.id}`, {
      method: 'DELETE',
      headers: { cookie: owner },
    });
    expect((await f.request('/api/frame/update/apk', { headers: { cookie } })).status).toBe(401);
  });

  test('sends one frame the update, hears how it went, and sees it come back updated', async () => {
    const f = await start();
    const owner = await f.signIn();
    const { cookie, device } = await pair(f, owner);

    const send = (body: object = {}) =>
      f.request(`/api/frame-settings/devices/${device.id}/update`, {
        ...json(body),
        headers: { 'content-type': 'application/json', cookie: owner },
      });

    await upload(f, owner, await apk('frame.apk'));
    expect((await send()).status).toBe(400);

    const open = await stream(f, cookie, 5);
    const pushed = nextEvent(open, FRAME_UPDATE_EVENT);

    expect((await send()).status).toBe(200);
    expect(await pushed).toEqual({
      versionCode: 7,
      versionName: '0.0.7',
      size: (await apk('frame.apk')).byteLength,
      sha256: new Bun.CryptoHasher('sha256').update(await apk('frame.apk')).digest('hex'),
      reinstall: false,
    });

    const report = (body: object) =>
      f.request('/api/frame/update', {
        ...json(body),
        headers: { 'content-type': 'application/json', cookie },
      });

    expect((await report({ versionCode: 7, state: 'waiting' })).status).toBe(200);
    await report({ versionCode: 9, state: 'failed', reason: 'Not this one' });
    expect((await view(f, owner)).devices[0]?.update).toMatchObject({ state: 'waiting' });
    expect(
      (
        await f.request('/api/frame/update', {
          ...json({ versionCode: 7, state: 'failed' }),
          headers: { 'content-type': 'application/json', cookie: owner },
        })
      ).status,
    ).toBe(403);

    const back = await stream(f, cookie, 7);

    expect((await view(f, owner)).devices[0]).toMatchObject({
      build: 7,
      update: { state: 'installed' },
    });
    await back.body?.cancel();

    const again = await stream(f, cookie, 7);

    expect((await send()).status).toBe(400);
    expect((await send({ reinstall: true })).status).toBe(200);
    await again.body?.cancel();
  });

  test('refuses an APK signed by another key, or older than the frame’s app', async () => {
    const f = await start();
    const owner = await f.signIn();
    const { cookie, device } = await pair(f, owner);

    const send = () =>
      f.request(`/api/frame-settings/devices/${device.id}/update`, {
        ...json({ reinstall: true }),
        headers: { 'content-type': 'application/json', cookie: owner },
      });

    await upload(f, owner, await apk('frame.apk'));

    const other = await stream(f, cookie, 5, 'b'.repeat(64));
    const refused = await send();

    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toContain('signed with the same key');
    await other.body?.cancel();

    const newer = await stream(f, cookie, 9);
    const older = await send();

    expect(older.status).toBe(400);
    expect((await older.json()).error).toContain('older');
    await newer.body?.cancel();
  });
});

describe('frame calendar route', () => {
  test('requires pairing, validates the view and day, and returns Visor events for the view', async () => {
    const f = await start();
    const unauth = await f.request('/api/frame/calendar/week/2026-12-02');

    expect(unauth.status).toBe(401);

    const owner = await f.signIn();
    const { cookie } = await pair(f, owner);

    const created = await f.request('/api/calendar', {
      ...json({
        title: 'Winter recital',
        body: 'Front row seats',
        location: 'Town hall',
        time: { kind: 'all-day', startDate: '2026-12-04', endDate: '2026-12-05' },
      }),
      headers: { 'content-type': 'application/json', cookie: owner },
    });

    expect(created.status).toBe(201);

    const bad = await f.request('/api/frame/calendar/year/2026-12-02', {
      headers: { cookie },
    });

    expect(bad.status).toBe(404);

    const ok = await f.request('/api/frame/calendar/week/2026-12-02', {
      headers: { cookie },
    });

    expect(ok.status).toBe(200);

    const body = (await ok.json()) as {
      start: string;
      end: string;
      label: string;
      items: { title: string; day: string; location?: string; allDay?: boolean }[];
    };

    expect(body.start).toBe('2026-11-30');
    expect(body.end).toBe('2026-12-07');
    expect(body.label).toBe('Nov 30 to Dec 6, 2026');
    expect(body.items).toContainEqual(
      expect.objectContaining({
        title: 'Winter recital',
        day: '2026-12-04',
        location: 'Town hall',
        allDay: true,
      }),
    );
  });
});
