import { afterEach, expect, test } from 'bun:test';

import { eventually } from '@visor/testing/eventually.fixture';

import { serveExternal, stopExternalServers } from '~/server/connectors/external-server.fixture';

import { createHomeAssistantClient } from './client';

const HOME = { url: 'http://homeassistant.local:8123', token: 'h'.repeat(40) };

const MB = 1024 * 1024;

const endless = () => {
  let pulled = 0;
  let cancelled = false;

  const body = new ReadableStream<Uint8Array>({
    pull: (controller) => {
      pulled++;
      controller.enqueue(new Uint8Array(MB));
    },
    cancel: () => {
      cancelled = true;
    },
  });

  return { body, pulled: () => pulled, cancelled: () => cancelled };
};

afterEach(stopExternalServers);

const clientOver = (answer: () => Response) =>
  createHomeAssistantClient(async () => HOME, (async () => answer()) as unknown as typeof fetch);

test('a picture past its limit is refused as it streams, not after', async () => {
  const art = endless();
  const map = endless();

  await expect(
    clientOver(() => new Response(art.body)).mediaArt('media_player.living'),
  ).rejects.toThrow('The picture for media_player.living is too big.');
  await eventually(art.cancelled, { message: 'The artwork kept streaming.' });
  expect(art.pulled()).toBeLessThan(10);

  await expect(clientOver(() => new Response(map.body)).image('image.vacuum_map')).rejects.toThrow(
    'The picture for image.vacuum_map is too big.',
  );
  await eventually(map.cancelled, { message: 'The map kept streaming.' });
  expect(map.pulled()).toBeLessThan(20);
});

test('a picture under its limit comes back whole, with its type', async () => {
  const client = clientOver(
    () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } }),
  );

  expect(await client.mediaArt('media_player.living')).toEqual({
    bytes: new Uint8Array([1, 2, 3]),
    type: 'image/png',
  });
  expect(await client.image('image.vacuum_map')).toEqual(new Uint8Array([1, 2, 3]));
});

test('an answer too big, not JSON or refused is an error, and stops streaming', async () => {
  const states = endless();

  await expect(clientOver(() => new Response(states.body)).states()).rejects.toThrow(
    'Home Assistant answered something unexpected.',
  );
  await eventually(states.cancelled, { message: 'The states kept streaming.' });

  await expect(clientOver(() => new Response('<html>')).states()).rejects.toThrow(
    'Home Assistant answered something unexpected.',
  );

  await expect(
    clientOver(() => new Response('Unauthorized', { status: 401 })).states(),
  ).rejects.toThrow('Home Assistant rejected the access token.');

  const page = endless();

  await expect(
    clientOver(() => new Response(page.body, { status: 500 })).state('light.gone'),
  ).rejects.toThrow('Home Assistant answered 500.');
  await eventually(page.cancelled, { message: 'The error page kept streaming.' });
});

test('info caches successful reads, retries after failures, and bypasses cache when asked fresh', async () => {
  let calls = 0;
  let fail = true;

  const client = clientOver(() => {
    calls += 1;

    if (fail) return new Response('Down', { status: 503 });

    return Response.json({ location_name: `Home ${calls}`, version: '2026.9.4' });
  });

  await expect(client.info()).rejects.toThrow('503');
  expect(calls).toBe(1);

  fail = false;
  expect(await client.info()).toEqual({ location_name: 'Home 2', version: '2026.9.4' });
  expect(await client.info()).toEqual({ location_name: 'Home 2', version: '2026.9.4' });
  expect(calls).toBe(2);

  expect(await client.info({ fresh: true })).toEqual({
    location_name: 'Home 3',
    version: '2026.9.4',
  });
  expect(calls).toBe(3);
});

test('an entity Home Assistant reports in an odd shape is left out, not the whole home', async () => {
  const light = { entity_id: 'light.kitchen', state: 'on', attributes: { brightness: 200 } };
  const client = clientOver(() => Response.json([light, { entity_id: 'sensor.broken', state: 3 }]));

  expect(await client.states()).toEqual([light]);
});

test('a home at a loopback address is read like any other', async () => {
  const light = { entity_id: 'light.kitchen', state: 'on', attributes: {} };
  const home = serveExternal(() => Response.json([light]));
  const client = createHomeAssistantClient(async () => ({ ...HOME, url: home.url.origin }));

  expect(await client.states()).toEqual([light]);
});

test('a redirect is refused, so the token never reaches where it points', async () => {
  const reached: string[] = [];

  const trap = serveExternal((request) => {
    reached.push(`${request.method} ${new URL(request.url).pathname}`);

    return Response.json([]);
  });

  let status = 302;

  const home = serveExternal(
    (request) =>
      new Response(null, {
        status,
        headers: { location: `${trap.url.origin}${new URL(request.url).pathname}` },
      }),
  );

  const client = createHomeAssistantClient(async () => ({ ...HOME, url: home.url.origin }));

  const reads: [number, () => Promise<unknown>][] = [
    [302, () => client.states()],
    [301, () => client.info({ fresh: true })],
    [307, () => client.callService('light', 'turn_on', { entity_id: 'light.kitchen' })],
    [308, () => client.mediaArt('media_player.living')],
    [303, () => client.image('image.vacuum_map')],
  ];

  for (const [answer, read] of reads) {
    status = answer;

    await expect(read()).rejects.toThrow('Home Assistant redirected Visor elsewhere.');
  }

  expect(reached).toEqual([]);
});
