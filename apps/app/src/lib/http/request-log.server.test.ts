import { afterAll, beforeEach, expect, it } from 'bun:test';

import { configure } from '@logtape/logtape';
import { Hono } from 'hono';

import { loggingConfig } from '~/server/logging/logging';

import { failure, requestLog } from './middleware.server';

const lines: string[] = [];
const write = (...args: unknown[]) => lines.push(args.map(String).join(' '));
const output = { debug: write, info: write, warn: write, error: write } as unknown as Console;
const token = 'a1b2c3d4'.repeat(8);

const testLevel = process.env.VISOR_LOG_LEVEL;

afterAll(() => {
  process.env.VISOR_LOG_LEVEL = testLevel;

  return configure({ ...loggingConfig(), reset: true });
});

beforeEach(async () => {
  lines.length = 0;
  process.env.VISOR_LOG_LEVEL = 'debug';
  await configure({ ...loggingConfig(output), reset: true });
});

const api = new Hono()
  .use(requestLog)
  .get('/api/auth/local-launch/:token', (c) => c.body(null, 204))
  .use(async (c, next) => (c.req.header('cookie') ? next() : c.json({}, 401)))
  .post('/api/tickets/:key/todos', (c) => c.body(null, 204));

const send = (path: string, init?: RequestInit) => api.request(`http://127.0.0.1${path}`, init);

it('logs the route template, never the path, query, headers or body', async () => {
  const response = await send(`/api/tickets/${token}/todos?token=query-secret`, {
    method: 'POST',
    headers: { authorization: 'Bearer header-secret', cookie: 'session=cookie-secret' },
    body: 'body-secret',
  });

  expect(response.status).toBe(204);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatch(/\[DBG\] visor·http: POST \/api\/tickets\/:key\/todos 204 \d+ms$/);

  for (const secret of [token, 'query-secret', 'header-secret', 'cookie-secret', 'body-secret']) {
    expect(lines[0]).not.toContain(secret);
  }
});

it('hides a token however its path is encoded, and names the route a sign-in check refused', async () => {
  const encoded = Array.from(token)
    .map((char) => `%${char.charCodeAt(0).toString(16)}`)
    .join('');

  await send(`/api/auth/local-launch/${encoded}`);
  await send(`/api/tickets/${token}/todos`, { method: 'POST' });

  expect(lines).toHaveLength(2);
  expect(lines[0]).toMatch(/GET \/api\/auth\/local-launch\/:token 204 \d+ms$/);
  expect(lines[1]).toMatch(/POST \/api\/tickets\/:key\/todos 401 \d+ms$/);

  for (const line of lines) {
    expect(line).not.toContain(token);
    expect(line).not.toContain(encoded.slice(0, 12));
  }
});

it('logs a fixed label for a path no route answers', async () => {
  const response = await send(`/api/unknown/${token}`, { headers: { cookie: 'session=x' } });

  expect(response.status).toBe(404);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatch(/GET \(unmatched\) 404 \d+ms$/);
  expect(lines[0]).not.toContain(token);
});

it('stays quiet at the default level', async () => {
  delete process.env.VISOR_LOG_LEVEL;
  await configure({ ...loggingConfig(output), reset: true });
  await send('/api/auth/local-launch/x');

  expect(lines).toEqual([]);
});

it("logs an unexpected failure's kind and where it came from, by its route, never its message", async () => {
  const failing = new Hono().onError(failure).get('/api/git/:part', () => {
    throw Object.assign(new Error("posix_spawn 'git' params: fixture-secret-token"), {
      code: 'ENOENT',
      syscall: 'posix_spawn',
    });
  });

  const response = await failing.request('http://127.0.0.1/api/git/status');

  expect(response.status).toBe(500);
  expect(lines[0]).toContain(
    '[ERR] visor·http: GET /api/git/:part failed with Error ENOENT posix_spawn',
  );
  expect(lines[0]).toContain('request-log.server.test.ts');
  expect(lines[0]).not.toContain('fixture-secret-token');
});

it('still logs a real failure as an error when its client has gone away', async () => {
  const client = new AbortController();

  const broken = new Hono().onError(failure).get('/api/rows', () => {
    client.abort();
    throw new Error('Database operation waited 30 seconds without admission.');
  });

  await broken.request('http://127.0.0.1/api/rows', { signal: client.signal });

  expect(lines).toEqual([
    expect.stringContaining('[ERR] visor·http: GET /api/rows failed with Error'),
  ]);
});

it('logs a request its client abandoned at debug, not as a failure', async () => {
  const client = new AbortController();

  const abandoned = new Hono().onError(failure).get('/api/rows', () => {
    client.abort();
    throw new DOMException('Database operation cancelled before admission.', 'AbortError');
  });

  await abandoned.request('http://127.0.0.1/api/rows', { signal: client.signal });

  expect(lines).toEqual([
    expect.stringMatching(
      /\[DBG\] visor·http: GET \/api\/rows stopped with AbortError after its client went away: /,
    ),
  ]);
});
