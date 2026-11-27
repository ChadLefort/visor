import { expect, it } from 'bun:test';

import { createApnsRelaySender } from './apns';

const phone = { token: 'ab'.repeat(32), environment: 'production' as const };

const alert = {
  type: 'alert' as const,
  payload: { aps: { alert: { title: 'Hi', body: 'There' } } },
};

it('posts alerts and Live Activities to the APNs relay and classifies Apple responses', async () => {
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  let response = () => Response.json({ status: 200 });

  const sender = createApnsRelaySender('https://visor-push.example.com/', (async (input, init) => {
    sent.push({
      url: String(input),
      body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
    });

    return response();
  }) as typeof fetch);

  expect(await sender.send(phone, { ...alert, collapseId: 'chat-1' })).toBe('sent');
  expect(sent[0]).toEqual({
    url: 'https://visor-push.example.com/push',
    body: {
      token: phone.token,
      environment: 'production',
      type: 'alert',
      payload: alert.payload,
      collapseId: 'chat-1',
    },
  });

  response = () => Response.json({ status: 410, reason: 'Unregistered' });
  expect(await sender.send(phone, alert)).toBe('gone');

  response = () => Response.json({ status: 400, reason: 'BadDeviceToken' });
  expect(await sender.send(phone, alert)).toBe('gone');

  response = () => Response.json({ status: 429, reason: 'TooManyRequests' });
  expect(await sender.send(phone, alert)).toBe('failed');

  response = () => new Response('down', { status: 503 });
  expect(await sender.send(phone, alert)).toBe('failed');

  response = () => new Response('<html>not json</html>', { status: 200 });
  expect(await sender.send(phone, alert)).toBe('failed');

  response = () => Response.json({ status: 200 });

  const liveActivity = {
    type: 'liveactivity' as const,
    payload: { aps: { event: 'update', timestamp: 1 } },
  };

  expect(await sender.send(phone, liveActivity)).toBe('sent');
  expect(sent.at(-1)?.body).toEqual({
    token: phone.token,
    environment: 'production',
    type: 'liveactivity',
    payload: liveActivity.payload,
  });
});

it('returns failed when the APNs relay cannot be reached', async () => {
  const sender = createApnsRelaySender('https://visor-push.example.com', (async () => {
    throw new Error('network down');
  }) as unknown as typeof fetch);

  expect(await sender.send(phone, alert)).toBe('failed');
});
