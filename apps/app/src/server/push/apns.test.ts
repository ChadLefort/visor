import { expect, it } from 'bun:test';

import type { ApnsRelayRequest } from '@visor/shared/push';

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
    sent.push({ url: String(input), body: JSON.parse(String(init?.body ?? '{}')) });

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

  response = () => Response.json({ status: 429, reason: 'TooManyRequests' });
  expect(await sender.send(alert)).toBe('failed');

  // The relay's own refusals, as when it limits a caller, never read as the phone being gone.
  response = () => Response.json({ error: 'Too many pushes.' }, { status: 429 });
  expect(await sender.send(alert)).toBe('failed');

  // A credential the relay no longer takes, which the phone must attest again for.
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

it('returns failed when the APNs relay cannot be reached', async () => {
  const sender = createApnsRelaySender('https://visor-push.example.com', (async () => {
    throw new Error('network down');
  }) as unknown as typeof fetch);

  expect(await sender.send(alert)).toBe('failed');
});
