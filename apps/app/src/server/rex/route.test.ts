import { expect, test } from 'bun:test';
import { gunzipSync } from 'node:zlib';

import { eventually } from '@visor/testing/eventually.fixture';

import { mountRoutes } from '~/lib/http/routes.fixture';
import { createTerminalChatService } from '~/server/terminal-chat/service';
import { createAgentLauncher } from '~/server/terminals/agents';

import { createRexBridge } from './bridge';
import { FIXTURE_SNAPSHOT, rexFixture } from './bridge.fixture';
import { readRexPrompt } from './respond';
import { createRexRoutes } from './route';

const hooks = () => ({ streams: new Set<() => void>(), authorized: async () => true });

const routes = (socket: string | undefined) =>
  mountRoutes(
    '/api',
    createRexRoutes(
      createRexBridge(socket),
      hooks,
      agents,
      createTerminalChatService(),
      async () => false,
      () => [],
    ),
  );

const agents = createAgentLauncher({
  projects: async () => ['/work/visor'],
  directoryOf: () => undefined,
  find: (command) => (command === 'pi' ? '/bin/pi' : undefined),
});

test('refuses a terminal that is not a Rex id', async () => {
  const response = await routes(undefined).request('/api/rex/blocks/home/block:x/events');

  expect(response.status).toBe(400);
});

test("streams a terminal's snapshot and output as base64, and its size as JSON", async () => {
  await using rex = await rexFixture();

  const response = await routes(rex.socket).request(
    `/api/rex/blocks/${rex.session}/${rex.block}/events`,
  );

  const reader = response.body?.getReader();
  let text = '';

  while (!text.includes('event: data')) {
    const chunk = await reader?.read();

    if (!chunk || chunk.done) break;

    text += new TextDecoder().decode(chunk.value);
  }

  await reader?.cancel();

  expect(text).toContain(`event: snapshot\ndata: ${FIXTURE_SNAPSHOT.toString('base64')}`);
  expect(text).toContain('event: resize\ndata: {"cols":40,"rows":12}');
  expect(text).toContain(`event: data\ndata: ${btoa('hello')}`);
});

test('zips a snapshot for a client that asks, and what follows it waits its turn', async () => {
  await using rex = await rexFixture();

  const response = await routes(rex.socket).request(
    `/api/rex/blocks/${rex.session}/${rex.block}/events?snapshot=gzip`,
  );

  const reader = response.body?.getReader();
  let text = '';

  while (!text.includes('event: data')) {
    const chunk = await reader?.read();

    if (!chunk || chunk.done) break;

    text += new TextDecoder().decode(chunk.value);
  }

  await reader?.cancel();

  const [, sent = ''] = /^event: snapshot\ndata: (.*)$/m.exec(text) ?? [];

  expect(Buffer.from(gunzipSync(Buffer.from(sent, 'base64')))).toEqual(FIXTURE_SNAPSHOT);
  expect([...text.matchAll(/^event: (.*)$/gm)].map(([, name]) => name)).toEqual([
    'snapshot',
    'resize',
    'data',
  ]);
});

test("an open chat view holds the phone's pane tall, and closing it gives the phone its size back", async () => {
  await using rex = await rexFixture();
  const app = routes(rex.socket);
  const terminal = `/api/rex/blocks/${rex.session}/${rex.block}`;
  const sizes = () => rex.called('com.superlogical.terminal.resize').map(({ args }) => args);
  const phone = (await app.request(`${terminal}/events`)).body?.getReader();

  await phone?.read();
  await app.request(`${terminal}/fit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cols: 44, rows: 18 }),
  });
  await eventually(() => sizes().length === 1);

  const chat = (await app.request(`${terminal}/chat/events`)).body?.getReader();

  await eventually(() => sizes().length === 2);
  expect(sizes().at(-1)).toEqual({ columns: 120, rows: 400 });

  await chat?.cancel();
  await eventually(() => sizes().length === 3);
  await phone?.cancel();

  expect(sizes().at(-1)).toEqual({ columns: 44, rows: 18 });
});

test('ends a stream Rex cannot start with the same exit as a program that exits', async () => {
  const response = await routes('/nonexistent/rex.sock').request(
    '/api/rex/blocks/session:00000000-0000-4000-8000-000000000001/block:00000000-0000-4000-8000-000000000002/events',
  );

  expect(await response.text()).toContain('event: exit\ndata: {"code":null}');
});

test("streams a pane's status as its program changes it, and lets go of Rex when the phone leaves", async () => {
  await using rex = await rexFixture();
  const response = await routes(rex.socket).request('/api/rex/events');
  const reader = response.body?.getReader();
  let text = '';

  await eventually(() => rex.called('session.attach_all').length === 1);
  rex.report(rex.block, [{ state: 'blocked' }]);

  while (!text.includes('event: status')) {
    const chunk = await reader?.read();

    if (!chunk || chunk.done) break;

    text += new TextDecoder().decode(chunk.value);
  }

  await reader?.cancel();

  expect(text).toContain(`event: status\ndata: {"block":"${rex.block}","status":"blocked"}`);
  await eventually(() => rex.controls().open === 0);
});

test('says when a pane starts another program, so the phone can offer its chat view', async () => {
  await using rex = await rexFixture();
  const response = await routes(rex.socket).request('/api/rex/events');
  const reader = response.body?.getReader();
  let text = '';

  await eventually(() => rex.called('session.attach_all').length === 1);
  rex.retitles(rex.block, 'vim');
  rex.runs(rex.block, { cwd: '/work/visor', argv0: 'claude' });

  while (!text.includes('event: sessions')) {
    const chunk = await reader?.read();

    if (!chunk || chunk.done) break;

    text += new TextDecoder().decode(chunk.value);
  }

  await reader?.cancel();

  expect(text).toContain(`event: sessions\ndata: {"session":"${rex.session}"}`);
  expect(rex.called('com.superlogical.terminal.process')).toEqual([]);
});

test('ends the status stream when Rex cannot be reached', async () => {
  const response = await routes('/nonexistent/rex.sock').request('/api/rex/events');

  expect(await response.text()).toBe('');
});

test('says when Rex cannot take what was typed', async () => {
  const response = await routes('/nonexistent/rex.sock').request(
    '/api/rex/blocks/session:00000000-0000-4000-8000-000000000001/block:00000000-0000-4000-8000-000000000002/input',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: 'ls' }),
    },
  );

  expect(response.status).toBe(502);
});

test('runs an action on a session and refuses one that isn’t', async () => {
  await using rex = await rexFixture();
  const app = routes(rex.socket);

  const post = (session: string, body: object) =>
    app.request(`/api/rex/sessions/${session}/actions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  const done = await post(rex.session, { action: 'zoom', block: rex.block });

  expect(await done.json()).toEqual({ focus: { session: rex.session, block: rex.block } });
  expect((await post(rex.session, { action: 'format-disk' })).status).toBe(400);
  expect(
    (await post(rex.session, { action: 'move-window', window: 'window:2', before: rex.block }))
      .status,
  ).toBe(400);
  expect((await post('home', { action: 'zoom' })).status).toBe(400);
});

test('a new agent tab runs an installed agent in one of the owner’s projects, and nothing else', async () => {
  await using rex = await rexFixture();
  const app = routes(rex.socket);

  const post = (body: object) =>
    app.request(`/api/rex/sessions/${rex.session}/actions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'new-agent', block: rex.block, ...body }),
    });

  const started = await post({ agent: 'pi', place: { kind: 'project', path: '/work/visor' } });

  expect(await started.json()).toEqual({ focus: { session: rex.session, block: rex.created } });
  expect(rex.called('session.new_window')).toEqual([
    expect.objectContaining({
      layout: {
        block: { flavor: 'com.superlogical.terminal.shell', options: { cwd: '/work/visor' } },
      },
    }),
  ]);
  expect(rex.written).toEqual(['pi\r']);
  expect((await post({ agent: 'codex', place: { kind: 'home' } })).status).toBe(400);
  expect((await post({ agent: 'pi', place: { kind: 'project', path: '/etc' } })).status).toBe(400);
});

const startSession = (socket: string, body: object = {}) =>
  routes(socket).request('/api/rex/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

test('starts a session and says which pane to show, or that Rex didn’t answer', async () => {
  await using rex = await rexFixture();

  expect(await (await startSession(rex.socket)).json()).toEqual({
    focus: { session: rex.newSession, block: rex.created },
  });
  expect(rex.written).toEqual([]);
  expect((await startSession('/nonexistent/rex.sock')).status).toBe(502);
});

test('responds to a blocked pane and refuses stale or invalid responses', async () => {
  await using rex = await rexFixture();
  const app = routes(rex.socket);

  rex.runs(rex.beside, { cwd: '/work/visor', name: 'codex', argv0: 'codex' });

  const bridge = createRexBridge(rex.socket);

  const prompt = await readRexPrompt(
    bridge,
    createTerminalChatService(),
    rex.session,
    rex.beside,
    await bridge.paneInfo(rex.session, rex.beside),
  );

  const promptId = prompt?.promptId;

  const respond = (block: string, body: object) =>
    app.request(`/api/rex/blocks/${rex.session}/${block}/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  const otherPrompt = await respond(rex.beside, { kind: 'allow', promptId: '0123456789abcdef' });

  expect(await otherPrompt.json()).toEqual({ ok: false, stale: true });
  expect(rex.written).toEqual([]);

  const allowed = await respond(rex.beside, { kind: 'allow', promptId });

  expect(allowed.status).toBe(200);
  expect(await allowed.json()).toEqual({ ok: true });
  expect(rex.written).toEqual(['\r']);

  const stale = await respond(rex.block, { kind: 'allow', promptId });

  expect(stale.status).toBe(200);
  expect(await stale.json()).toEqual({ ok: false, stale: true });
  expect(rex.written).toEqual(['\r']);

  expect((await respond(rex.beside, { kind: 'explode', promptId })).status).toBe(400);
  expect((await respond(rex.beside, { kind: 'allow' })).status).toBe(400);
});

test('types key steps into a pane, refusing raw bytes', async () => {
  await using rex = await rexFixture();
  const app = routes(rex.socket);

  const keys = (steps: object[], message?: object) =>
    app.request(`/api/rex/blocks/${rex.session}/${rex.block}/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ steps, message }),
    });

  const opened = rex.controls().opened;

  const typed = await keys([
    { kind: 'paste', text: '/model opus' },
    { kind: 'key', key: 'enter' },
  ]);

  expect(await typed.json()).toEqual({ ok: true });
  expect(rex.written).toEqual(['\u001b[200~/model opus\u001b[201~', '\r']);
  expect(rex.controls().opened - opened).toBe(1);

  const sent = await keys([{ kind: 'paste', text: 'Ship it' }], { text: 'Ship it', images: 0 });

  expect(await sent.json()).toEqual({ ok: true });
  expect(rex.written.at(-1)).toBe('\u001b[200~Ship it\u001b[201~');
  expect((await keys([{ kind: 'paste', text: 'Ship it' }], { text: 'Ship it' })).status).toBe(400);
  expect((await keys([{ kind: 'raw', data: '\u0003' }])).status).toBe(400);
  expect((await keys([])).status).toBe(400);
});

test("sends nothing for a pane's send now while nothing it was sent waits", async () => {
  await using rex = await rexFixture();

  rex.runs(rex.block, { cwd: '/work/visor', name: 'claude', argv0: 'claude' });

  const sent = await routes(rex.socket).request(
    `/api/rex/blocks/${rex.session}/${rex.block}/chat/send-now`,
    { method: 'POST' },
  );

  expect(await sent.json()).toEqual({ ok: true });
  expect(rex.written).toEqual([]);
});

test('presses Return again when Claude Code in a Rex pane keeps the message in its input box', async () => {
  const rule = '─'.repeat(40);

  await using rex = await rexFixture({
    output: (written) => {
      const typed = written
        .filter((data) => data.startsWith('\u001b[200~'))
        .map((data) => data.slice(6, -6));

      const taken = written.filter((data) => data === '\r').length > 1;

      return [rule, `❯ ${taken ? '' : typed.join('')}`, rule, ''].join('\n');
    },
  });

  rex.runs(rex.block, { cwd: '/work/visor', name: 'claude', argv0: 'claude' });

  const sent = await routes(rex.socket).request(
    `/api/rex/blocks/${rex.session}/${rex.block}/keys`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        steps: [
          { kind: 'paste', text: 'Ship it' },
          { kind: 'key', key: 'enter' },
        ],
        message: { text: 'Ship it', images: 0 },
      }),
    },
  );

  expect(await sent.json()).toEqual({ ok: true });
  expect(rex.written).toEqual(['\u001b[200~Ship it\u001b[201~', '\r', '\r']);
});

test('says why a message was not typed while Claude Code asks something', async () => {
  await using rex = await rexFixture({
    output: () =>
      [
        '─'.repeat(40),
        ' Trust this folder?',
        '',
        ' ❯ No, exit',
        '   Yes, I trust this folder',
        '',
        ' enter to confirm · esc to cancel',
      ].join('\n'),
  });

  rex.runs(rex.block, { cwd: '/work/visor', name: 'claude', argv0: 'claude' });

  const sent = await routes(rex.socket).request(
    `/api/rex/blocks/${rex.session}/${rex.block}/keys`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        steps: [
          { kind: 'paste', text: 'Ship it' },
          { kind: 'key', key: 'enter' },
        ],
        message: { text: 'Ship it', images: 0 },
      }),
    },
  );

  expect(sent.status).toBe(409);
  expect(await sent.json()).toEqual({
    error: 'The agent is asking something in its terminal. Answer that first.',
  });
  expect(rex.written).toEqual([]);
});

test('a new session can start an installed agent in one of the owner’s projects', async () => {
  await using rex = await rexFixture();

  const started = await startSession(rex.socket, {
    agent: { agent: 'pi', place: { kind: 'project', path: '/work/visor' } },
  });

  expect(await started.json()).toEqual({ focus: { session: rex.newSession, block: rex.created } });
  expect(rex.called('session.create')).toEqual([
    {
      initial_windows: [
        {
          layout: {
            block: { flavor: 'com.superlogical.terminal.shell', options: { cwd: '/work/visor' } },
          },
        },
      ],
    },
  ]);
  expect(rex.written).toEqual(['pi\r']);
  expect(
    (
      await startSession(rex.socket, {
        agent: { agent: 'pi', place: { kind: 'project', path: '/etc' } },
      })
    ).status,
  ).toBe(400);
  expect(rex.called('session.create')).toHaveLength(1);
});

test("answers the agents working in Rex panes as their Live Activity rows, for the phone's own copy", async () => {
  const row = {
    key: 'rex:session:00000000-0000-4000-8000-000000000001:block:00000000-0000-4000-8000-000000000002',
    title: 'Fframes promo videos',
    stage: 'Working',
    status: 'running' as const,
    detail: 'Claude Code in fframes',
    since: '2026-12-05T12:00:00.000Z',
  };

  const response = await mountRoutes(
    '/api',
    createRexRoutes(
      createRexBridge(undefined),
      hooks,
      agents,
      createTerminalChatService(),
      async () => false,
      () => [row],
    ),
  ).request('/api/rex/activity');

  expect(await response.json()).toEqual([row]);
});
