import { afterEach, expect, it } from 'bun:test';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { LspSessionSchema } from '@visor/shared/code/lsp-providers';

import type { StreamHooks } from '~/lib/http/response.server';
import { mountRoutes } from '~/lib/http/routes.fixture';
import type { Application } from '~/server/runtime/application.ts';

import { createLspRoutes } from './route';
import { withoutCopilot } from './servers.fixture';
import { createTrackedLspSessions } from './sessions.fixture';

const sessions = createTrackedLspSessions();

let allowedDirectories = ['/tmp'];

afterEach(() => {
  sessions.closeAll();
  streamHooks = hooks();
  allowedDirectories = ['/tmp'];
});

const app = {
  code: {
    folders: async () => [{ path: '/tmp', name: 'tmp', detail: '', terminal: 'home' }],
    allowed: async (directory: string) => allowedDirectories.includes(directory),
    listed: async (_directory: string, path: string) => path === 'app.ts',
  },
} as unknown as Application;

const hooks = (): StreamHooks => ({ streams: new Set(), authorized: async () => true });
let streamHooks = hooks();

const routes = mountRoutes(
  '/api/code',
  createLspRoutes(app.code, sessions, () => streamHooks, withoutCopilot),
);

const events = (directory: string, language: string, signal?: AbortSignal) =>
  routes.fetch(
    new Request(
      `http://pi/api/code/lsp/events?${new URLSearchParams({ folder: directory, language })}`,
      {
        signal,
      },
    ),
  );

const refusal = async (response: Response | Promise<Response>) => {
  const refused = await response;

  expect(refused.status).toBe(400);

  return ((await refused.json()) as { error: string }).error;
};

const firstEvent = async (response: Response | undefined) => {
  const reader = response?.body?.getReader();
  const { value } = (await reader?.read()) ?? {};

  return new TextDecoder().decode(value);
};

it('refuses a directory the Code view doesn’t know', async () => {
  expect(await refusal(events('/etc', 'typescript'))).toContain('Choose a project');
});

it('says when there’s no server for a language', async () => {
  expect(await firstEvent(await events('/tmp', 'cobol'))).toContain('event: unavailable');
  expect(sessions.size()).toBe(0);
});

it('takes only a language from the page, however it’s dressed up as something to run', async () => {
  for (const language of ['/bin/sh', 'sh -c true', '../../bin/sh', '__proto__']) {
    expect(await firstEvent(await events('/tmp', language))).toContain('event: unavailable');
    expect(sessions.size()).toBe(0);
  }
});

it('starts a server and says how to reach it, until the request goes away', async () => {
  const leaving = new AbortController();
  const event = await firstEvent(await events('/tmp', 'typescript', leaving.signal));

  expect(event).toContain('event: session');
  expect(sessions.size()).toBe(1);
  leaving.abort();
  expect(sessions.size()).toBe(0);
});

it('takes messages for a session, and says when it’s gone', async () => {
  const post = (message: unknown) =>
    routes.fetch(
      new Request('http://pi/api/code/lsp/00000000-0000-0000-0000-000000000000', {
        method: 'POST',
        body: JSON.stringify({ message }),
      }),
    );

  expect((await post('{}')).status).toBe(410);
  expect(await refusal(post(1))).toContain('is text');
});

it('finishes the request when there’s no server, so nothing’s left behind', async () => {
  let finished = 0;

  streamHooks = { ...hooks(), finish: () => (finished += 1) };
  await events('/tmp', 'cobol');

  expect(finished).toBe(1);
});

it('won’t pass on questions about files Code doesn’t serve', async () => {
  const leaving = new AbortController();
  const stream = await events('/tmp', 'typescript', leaving.signal);
  const opened = await firstEvent(stream);
  const { id } = LspSessionSchema.parse(JSON.parse(/data: (.*)/.exec(opened)?.[1] ?? '{}'));

  const ask = (uri: string) =>
    routes.fetch(
      new Request(`http://pi/api/code/lsp/${id}`, {
        method: 'POST',
        body: JSON.stringify({
          message: JSON.stringify({
            id: 1,
            method: 'textDocument/hover',
            params: { textDocument: { uri } },
          }),
        }),
      }),
    );

  expect(await refusal(ask('file:///tmp/.env.ts'))).toContain('Git ignores');
  expect(await refusal(ask('file:///etc/passwd'))).toContain('Git ignores');
  expect((await ask('file:///tmp/app.ts')).status).toBe(200);
  leaving.abort();
});

it('ends a session once its directory leaves the Code view, even for a message naming no file', async () => {
  const stream = await events('/tmp', 'typescript');

  const { id } = LspSessionSchema.parse(
    JSON.parse(/data: (.*)/.exec(await firstEvent(stream))?.[1] ?? '{}'),
  );

  const search = () =>
    routes.fetch(
      new Request(`http://pi/api/code/lsp/${id}`, {
        method: 'POST',
        body: JSON.stringify({
          message: JSON.stringify({ id: 1, method: 'workspace/symbol', params: { query: 'a' } }),
        }),
      }),
    );

  expect((await search()).status).toBe(200);

  allowedDirectories = [];

  expect((await search()).status).toBe(410);
  expect(sessions.size()).toBe(0);
});

it('says when a server dies, and after a few goes stops starting it', async () => {
  const bin = await mkdtemp(join(tmpdir(), 'pi-lsp-bin-'));
  const saved = process.env.PATH;
  const server = join(bin, 'vscode-html-language-server');

  await writeFile(server, '#!/bin/sh\nexit 1\n');
  await chmod(server, 0o755);
  process.env.PATH = `${bin}:${saved}`;

  const stream = async () => new Response((await events('/tmp', 'html'))?.body).text();

  try {
    for (let times = 0; times < 3; times += 1) {
      expect(await stream()).toContain('The HTML language server stopped.');
    }

    const refused = await stream();

    expect(refused).toContain('The HTML language server keeps stopping.');
    expect(refused).not.toContain('event: session');
    expect(sessions.size()).toBe(0);
  } finally {
    process.env.PATH = saved;
    await rm(bin, { recursive: true, force: true });
  }
});

it('reports a session lost while validating a file instead of accepting a discarded write', async () => {
  const checking = Promise.withResolvers<void>();
  const listed = Promise.withResolvers<boolean>();

  const racedApp = {
    code: {
      ...app.code,
      listed: async () => {
        checking.resolve();

        return listed.promise;
      },
    },
  } as unknown as Application;

  const racedRoutes = mountRoutes(
    '/api/code',
    createLspRoutes(racedApp.code, sessions, () => streamHooks, withoutCopilot),
  );

  const id = sessions.open(
    '/tmp',
    { command: [process.execPath, '-e', 'process.stdin.resume()'] },
    { message: () => {}, ended: () => {} },
  );

  const response = racedRoutes.fetch(
    new Request(`http://pi/api/code/lsp/${id}`, {
      method: 'POST',
      body: JSON.stringify({
        message: JSON.stringify({
          id: 1,
          method: 'textDocument/hover',
          params: { textDocument: { uri: 'file:///tmp/app.ts' } },
        }),
      }),
    }),
  );

  await checking.promise;
  sessions.close(id);
  listed.resolve(true);
  expect((await response).status).toBe(410);
});
