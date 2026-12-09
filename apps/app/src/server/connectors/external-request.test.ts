import { afterEach, expect, test } from 'bun:test';

import { requestExternal } from './external-request';
import { serveExternal, stopExternalServers } from './external-server.fixture';

afterEach(stopExternalServers);

test('a redirect anywhere is refused before its credentials go along', async () => {
  const reached: (string | null)[] = [];

  const trap = serveExternal((request) => {
    reached.push(request.headers.get('x-api-key'));

    return Response.json({ stolen: true });
  });

  const port = trap.port;

  const targets = [
    `http://127.0.0.1:${port}/`,
    `http://localhost:${port}/`,
    `http://[::1]:${port}/`,
    `http://[::ffff:127.0.0.1]:${port}/`,
    `http://[::ffff:7f00:1]:${port}/`,
    'http://100.64.0.1/',
    'http://169.254.169.254/latest/meta-data/',
  ];

  for (const location of targets) {
    const service = serveExternal(() => new Response(null, { status: 302, headers: { location } }));

    await expect(
      requestExternal(fetch, {
        service: 'Immich',
        url: service.url.href,
        headers: { 'x-api-key': 'secret' },
      }),
    ).rejects.toThrow('Immich redirected Visor elsewhere.');
  }

  expect(reached).toEqual([]);
});

test('an answer is read with its type, and a refusal says what the service answered', async () => {
  const service = serveExternal((request) =>
    new URL(request.url).pathname === '/ok'
      ? Response.json({ ok: true })
      : new Response('Nope', { status: 403 }),
  );

  const request = (path: string) =>
    requestExternal(fetch, { service: 'Beszel', url: `${service.url.origin}${path}`, headers: {} });

  const answer = await request('/ok');

  expect(answer.type).toStartWith('application/json');
  expect(await answer.json(1024)).toEqual({ ok: true });

  await expect(request('/refused')).rejects.toThrow('Beszel answered 403.');
});
