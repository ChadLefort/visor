import { expect, it } from 'bun:test';

import type { ApnsRelayRequest } from '@visor/shared/notifications/push';

import { createApnsRelaySender } from './apns';

const alert: ApnsRelayRequest = {
  type: 'alert',
  token: 'ab'.repeat(32),
  environment: 'production',
  credential: 'c'.repeat(43),
  enc: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8',
};

it('posts alerts and Live Activities to the APNs relay, and classifies Apple responses', async () => {
  const sent: { url: string; body: unknown }[] = [];
  let response = () => Response.json({ status: 200 });

  const sender = createApnsRelaySender('https://visor-push.example.com/', (async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    sent.push({
      url,
      body: JSON.parse(typeof init?.body === 'string' ? init.body : '{}'),
    });

    return response();
  }) as typeof fetch);

  expect(await sender.send({ ...alert, collapseId: 'chat-1' })).toBe('sent');
  expect(sent[0]).toEqual({
    url: 'https://visor-push.example.com/push',
    body: { ...alert, collapseId: 'chat-1' },
  });

  response = () => Response.json({ status: 410, reason: 'Unregistered' });
  expect(await sender.send(alert)).toBe('gone');

  response = () => Response.json({ status: 400, reason: 'BadDeviceToken' });
  expect(await sender.send(alert)).toBe('gone');

  response = () => Response.json({ error: 'No credential.' }, { status: 401 });
  expect(await sender.send(alert)).toBe('refused');

  response = () => new Response('<html>not json</html>', { status: 200 });
  expect(await sender.send(alert)).toBe('failed');

  response = () => Response.json({ status: 200 });

  const liveActivity: ApnsRelayRequest = {
    type: 'liveactivity',
    token: 'cd'.repeat(80),
    device: alert.token,
    environment: 'production',
    credential: alert.credential,
    payload: {
      aps: {
        event: 'update',
        timestamp: 1,
        'content-state': { runs: [], running: 0, needs: 0, detail: '' },
      },
    },
  };

  expect(await sender.send(liveActivity)).toBe('sent');
  expect(sent.at(-1)?.body).toEqual(liveActivity);
});

it('tells a push that never got through from one that was refused', async () => {
  const answering = (answer: () => Response) =>
    createApnsRelaySender('https://visor-push.example.com', (async () =>
      answer()) as unknown as typeof fetch).send(alert);

  expect(
    await answering(() => {
      throw new Error('network down');
    }),
  ).toBe('unreachable');
  expect(await answering(() => new Response(null, { status: 502 }))).toBe('unreachable');
  expect(await answering(() => Response.json({ status: 503, reason: 'Shutdown' }))).toBe(
    'unreachable',
  );

  for (const later of [
    Response.json({ error: 'Too many pushes.' }, { status: 429 }),
    Response.json({ status: 429, reason: 'TooManyRequests' }),
    Response.json({ status: 403, reason: 'ExpiredProviderToken' }),
    Response.json({ status: 403, reason: 'InvalidProviderToken' }),
  ]) {
    expect(await answering(() => later)).toBe('unreachable');
  }

  expect(await answering(() => Response.json({ status: 403, reason: 'TopicDisallowed' }))).toBe(
    'failed',
  );
});
