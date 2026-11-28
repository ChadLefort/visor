import { expect, it } from 'bun:test';

import { createApnsRelaySender } from './apns';

const phone = { token: 'ab'.repeat(32), environment: 'production' as const };

const alert = {
  type: 'alert' as const,
  payload: { aps: { alert: { title: 'Hi', body: 'There' } } },
};

it('posts alerts and Live Activities to the APNs relay, classifies Apple responses, and says when a token moved environment', async () => {
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  const moves: [string, string][] = [];
  let response = () => Response.json({ status: 200, environment: 'production' });

  const sender = createApnsRelaySender('https://visor-push.example.com/', {
    fetch: (async (input, init) => {
      sent.push({
        url: String(input),
        body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
      });

      return response();
    }) as typeof fetch,
    moved: async (token, environment) => {
      moves.push([token, environment]);
    },
  });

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

  const environment = 'production';

  response = () => Response.json({ status: 410, reason: 'Unregistered', environment });
  expect(await sender.send(phone, alert)).toBe('gone');

  response = () => Response.json({ status: 400, reason: 'BadDeviceToken', environment });
  expect(await sender.send(phone, alert)).toBe('gone');

  response = () => Response.json({ status: 429, reason: 'TooManyRequests', environment });
  expect(await sender.send(phone, alert)).toBe('failed');

  // The relay's own refusals, as when it limits a caller, never read as the phone being gone.
  response = () => Response.json({ error: 'Too many pushes.' }, { status: 429 });
  expect(await sender.send(phone, alert)).toBe('failed');

  response = () => new Response('<html>not json</html>', { status: 200 });
  expect(await sender.send(phone, alert)).toBe('failed');

  // Apple refused in the other environment too, so the token stays where it was.
  response = () =>
    Response.json({ status: 400, reason: 'BadDeviceToken', environment: 'development' });
  expect(await sender.send(phone, alert)).toBe('gone');
  expect(moves).toEqual([]);

  response = () => Response.json({ status: 200, environment: 'development' });
  expect(await sender.send(phone, alert)).toBe('sent');
  expect(moves).toEqual([[phone.token, 'development']]);

  response = () => Response.json({ status: 200, environment });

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
  const sender = createApnsRelaySender('https://visor-push.example.com', {
    fetch: (async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch,
    moved: async () => {},
  });

  expect(await sender.send(phone, alert)).toBe('failed');
});
