import { expect, it } from 'bun:test';

import { parsePushConfig } from './config';
import { createVapidKeys, fromBase64Url, sendPush, toBase64Url, type VapidKeys } from './web-push';

const encoder = new TextEncoder();

const hkdf = async (
  salt: Uint8Array<ArrayBuffer>,
  ikm: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  length: number,
) => {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);

  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8),
  );
};

/** What the browser does with an aes128gcm body: RFC 8291's key schedule, from its own keys. */
const decrypt = async (
  body: Uint8Array<ArrayBuffer>,
  browser: { publicKey: string; privateKey: CryptoKey; auth: string },
) => {
  const salt = body.slice(0, 16);
  const idLength = body[20] ?? 0;
  const serverKey = body.slice(21, 21 + idLength);
  const browserKey = fromBase64Url(browser.publicKey);

  const server = await crypto.subtle.importKey(
    'raw',
    serverKey,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );

  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: server }, browser.privateKey, 256),
  );

  const info = new Uint8Array([
    ...encoder.encode('WebPush: info\u0000'),
    ...browserKey,
    ...serverKey,
  ]);

  const ikm = await hkdf(fromBase64Url(browser.auth), shared, info, 32);
  const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\u0000'), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\u0000'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);

  const record = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, body.slice(21 + idLength)),
  );

  // The last record ends with a 0x02 delimiter, then any zero padding.
  return new TextDecoder().decode(record.slice(0, record.lastIndexOf(2)));
};

// web-push does the encryption and signing; these cover what Visor asks of it, that a browser can
// read what Visor posts, and how Visor reads the answer.
const newBrowser = async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ]);

  return {
    publicKey: toBase64Url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))),
    privateKey: pair.privateKey,
    auth: toBase64Url(crypto.getRandomValues(new Uint8Array(16))),
  };
};

const sendTo = async (
  browser: Awaited<ReturnType<typeof newBrowser>>,
  options: { keys?: VapidKeys; status?: number; subject?: string; payload?: unknown } = {},
) => {
  const sent: Request[] = [];

  const result = await sendPush({
    subscription: {
      endpoint: 'https://web.push.apple.com/QGuQyavXutnMEUw',
      p256dh: browser.publicKey,
      auth: browser.auth,
    },
    payload: options.payload ?? { title: 'Hello' },
    keys: options.keys ?? createVapidKeys(),
    subject: options.subject ?? 'https://pi.example.com',
    fetch: (async (url: string | URL | Request, init?: RequestInit) => {
      sent.push(new Request(url, init));

      return new Response(null, { status: options.status ?? 201 });
    }) as typeof fetch,
  });

  return { result, request: sent[0] };
};

const contactOf = (request: Request | undefined) => {
  const [, token] = /^vapid t=([^,]+),/.exec(request?.headers.get('authorization') ?? '') ?? [];

  return JSON.parse(Buffer.from(token?.split('.')[1] ?? '', 'base64url').toString()).sub;
};

it('posts an urgent message that waits a day, signed for its contact, that only the browser can read', async () => {
  const browser = await newBrowser();

  const payload = {
    title: 'Hello',
    body: 'Ready for review',
    url: '/tickets/PROJ-1',
    tag: 'PROJ-1',
  };

  const { result, request } = await sendTo(browser, { payload });
  const body = new Uint8Array((await request?.arrayBuffer()) ?? new ArrayBuffer(0));

  expect(result).toBe('sent');
  expect(request?.headers.get('content-encoding')).toBe('aes128gcm');
  expect(request?.headers.get('ttl')).toBe(String(24 * 60 * 60));
  expect(request?.headers.get('urgency')).toBe('high');
  expect(new TextDecoder().decode(body)).not.toContain('Hello');
  expect(JSON.parse(await decrypt(body, browser))).toEqual(payload);
  expect(contactOf(request)).toBe('https://pi.example.com');
});

it('keeps sending with a key stored as a JWK before web-push', async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);

  const publicKey = toBase64Url(
    new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)),
  );

  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const { vapid } = parsePushConfig({ vapid: { publicKey, privateKey: jwk }, devices: [] });

  expect(vapid).toEqual({ publicKey, privateKey: jwk.d ?? '' });
  expect((await sendTo(await newBrowser(), { ...(vapid ? { keys: vapid } : {}) })).result).toBe(
    'sent',
  );
  expect(parsePushConfig({ vapid, devices: [] }).vapid).toEqual(vapid);
});

it('drops stored keys that are not a P-256 pair', () => {
  const { publicKey } = createVapidKeys();

  expect(parsePushConfig({ vapid: { publicKey, privateKey: 'short' } }).vapid).toBeUndefined();
  expect(
    parsePushConfig({ vapid: { publicKey, privateKey: { kty: 'EC' } } }).vapid,
  ).toBeUndefined();
  expect(
    parsePushConfig({ vapid: { publicKey: 'short', privateKey: createVapidKeys().privateKey } })
      .vapid,
  ).toBeUndefined();
});

it('names a mailto contact for a browser that subscribed from plain http on localhost', async () => {
  const { result, request } = await sendTo(await newBrowser(), {
    subject: 'http://localhost:3141',
  });

  expect(result).toBe('sent');
  expect(contactOf(request)).toBe('mailto:pi@localhost');
});

it('reports endpoints that are gone, and failures', async () => {
  const browser = await newBrowser();

  expect((await sendTo(browser, { status: 410 })).result).toBe('gone');
  expect((await sendTo(browser, { status: 404 })).result).toBe('gone');
  expect((await sendTo(browser, { status: 500 })).result).toBe('failed');

  expect(
    await sendPush({
      subscription: {
        endpoint: 'https://fcm.googleapis.com/fcm/send/x',
        p256dh: browser.publicKey,
        auth: browser.auth,
      },
      payload: {},
      keys: createVapidKeys(),
      subject: 'https://pi.example.com',
      fetch: (async () => {
        throw new TypeError('offline');
      }) as unknown as typeof fetch,
    }),
  ).toBe('failed');
});
