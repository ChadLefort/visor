import { createHash, createPrivateKey, sign } from 'node:crypto';
import { type ClientHttp2Session, connect, constants } from 'node:http2';

import { getLogger } from '@logtape/logtape';
import type { ApnsEnvironment, ApnsKey } from '@visor/shared/push';

import type { PushResult } from './web-push';

/** One request to APNs; `path` names the device token, so none of it is ever logged. */
export type ApnsRequest = {
  host: string;
  path: string;
  headers: Record<string, string>;
  body: string;
};

export type ApnsResponse = { status: number; reason?: string };

/** How requests reach Apple: HTTP/2 in the app, a fake in tests. */
export type ApnsTransport = {
  send: (request: ApnsRequest) => Promise<ApnsResponse>;
  close: () => void;
};

/** What one push says: an alert, or a Live Activity's update, end or start. */
export type ApnsMessage = {
  type: 'alert' | 'liveactivity';
  payload: unknown;
  /** A newer push with the same id replaces this one on the phone. */
  collapseId?: string;
};

const logger = getLogger(['visor', 'push', 'apns']);

const HOSTS: Record<ApnsEnvironment, string> = {
  production: 'api.push.apple.com',
  development: 'api.sandbox.push.apple.com',
};

// Apple refuses a provider token older than an hour and one renewed more often than every 20
// minutes, so one is kept for 50.
const TOKEN_REUSE_MS = 50 * 60_000;

/** Whether the text is a P-256 private key, which is what Apple's .p8 files hold. */
export const isSigningKey = (pem: string) => {
  try {
    const key = createPrivateKey(pem);

    return key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'prime256v1';
  } catch {
    // Text that isn't a private key at all is no signing key either.

    return false;
  }
};

const encoded = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** The ES256 provider token APNs takes as the bearer: the Key ID, the Team ID and when it was made. */
const providerToken = (credentials: ApnsKey, issuedAt: number) => {
  const unsigned = `${encoded({ alg: 'ES256', kid: credentials.keyId })}.${encoded({
    iss: credentials.teamId,
    iat: Math.floor(issuedAt / 1000),
  })}`;

  // JWS wants the raw r and s, not the DER signature Node makes by default.
  const signature = sign('sha256', Buffer.from(unsigned), {
    key: createPrivateKey(credentials.key),
    dsaEncoding: 'ieee-p1363',
  });

  return `${unsigned}.${signature.toString('base64url')}`;
};

// Apple caps the collapse id at 64 bytes; a longer one is hashed to 64 hex characters.
const collapseId = (id: string) =>
  Buffer.byteLength(id) <= 64 ? id : createHash('sha256').update(id).digest('hex');

const resultOf = ({ status, reason }: ApnsResponse): PushResult => {
  if (status === 200) return 'sent';

  // The app was removed, or the token belongs to another environment.
  if (status === 410 || reason === 'BadDeviceToken') return 'gone';

  return 'failed';
};

// However the connection fails, a push gives up after this long, so a poll is never held up.
const SEND_DEADLINE_MS = 15_000;

const deadline = <T>(work: Promise<T>) => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('APNs took too long.')), SEND_DEADLINE_MS);
  });

  return Promise.race([work, expired]).finally(() => clearTimeout(timer));
};

/**
 * Sends pushes through APNs with token-based authentication, making a new provider token every 50
 * minutes, or sooner when Apple says the last one expired or the key changed.
 */
type Device = { token: string; environment: ApnsEnvironment };

// A push's headers: the provider token, the topic its type needs and how long it may wait.
const apnsRequest = (
  credentials: ApnsKey,
  device: Device,
  message: ApnsMessage,
  bearer: string,
  time: number,
) => ({
  host: HOSTS[device.environment],
  path: `/3/device/${device.token}`,
  headers: {
    authorization: `bearer ${bearer}`,
    'apns-topic':
      message.type === 'liveactivity'
        ? `${credentials.topic}.push-type.liveactivity`
        : credentials.topic,
    'apns-push-type': message.type,
    'apns-priority': '10',
    'apns-expiration': String(Math.floor(time / 1000) + 24 * 60 * 60),
    ...(message.collapseId ? { 'apns-collapse-id': collapseId(message.collapseId) } : {}),
  },
  body: JSON.stringify(message.payload),
});

// Apple's status and reason say what to fix, such as a wrong Key ID or bundle id; the token and
// payload stay out of the log.
const logRefusal = (type: ApnsMessage['type'], response: { status: number; reason?: string }) => {
  if (response.status !== 200)
    logger.warning('APNs refused a {type} push: {status} {reason}', {
      type,
      status: response.status,
      reason: response.reason ?? '',
    });
};

export const createApnsSender = (transport: ApnsTransport, now = () => Date.now()) => {
  let cached: { key: ApnsKey; issuedAt: number; token: string } | undefined;

  const bearer = (credentials: ApnsKey) => {
    const time = now();

    if (cached?.key !== credentials || time - cached.issuedAt >= TOKEN_REUSE_MS)
      cached = { key: credentials, issuedAt: time, token: providerToken(credentials, time) };

    return cached.token;
  };

  return {
    send: async (
      credentials: ApnsKey,
      device: Device,
      message: ApnsMessage,
    ): Promise<PushResult> => {
      try {
        const response = await deadline(
          transport.send(apnsRequest(credentials, device, message, bearer(credentials), now())),
        );

        if (
          response.reason === 'ExpiredProviderToken' ||
          response.reason === 'InvalidProviderToken'
        )
          cached = undefined;

        logRefusal(message.type, response);

        return resultOf(response);
      } catch {
        logger.warning('A {type} push could not reach APNs.', { type: message.type });

        return 'failed';
      }
    },
    close: () => transport.close(),
  };
};

const REQUEST_TIMEOUT_MS = 10_000;

const reasonOf = (text: string) => {
  try {
    const body: unknown = JSON.parse(text);

    return typeof body === 'object' && body !== null && 'reason' in body
      ? String(body.reason)
      : undefined;
  } catch {
    // An empty body, as a sent push gets, has no reason.

    return undefined;
  }
};

/**
 * APNs speaks only HTTP/2, which Bun's fetch doesn't, so requests go through node:http2, one
 * connection per host, opened on the first push and again after Apple closes it or a push on it
 * times out.
 */
export const createHttp2Transport = (timeoutMs = REQUEST_TIMEOUT_MS): ApnsTransport => {
  const sessions = new Map<string, ClientHttp2Session>();

  const session = (host: string) => {
    const open = sessions.get(host);

    if (open && !open.closed && !open.destroyed) return open;

    const next = connect(`https://${host}`);

    const forget = () => {
      if (sessions.get(host) === next) sessions.delete(host);
    };

    next.on('error', forget);
    next.on('goaway', forget);
    next.on('close', forget);
    // An idle connection doesn't keep the server from exiting.
    next.unref();
    sessions.set(host, next);

    return next;
  };

  return {
    send: ({ host, path, headers, body }) =>
      new Promise((resolve, reject) => {
        const open = session(host);

        const request = open.request({
          ':method': 'POST',
          ':path': path,
          'content-type': 'application/json',
          ...headers,
        });

        let status = 0;
        let text = '';

        // A connection that stalls once stalls every push after, so it's dropped for a new one.
        const timer = setTimeout(() => {
          request.close(constants.NGHTTP2_CANCEL);
          open.destroy();

          if (sessions.get(host) === open) sessions.delete(host);

          reject(new Error('APNs took too long to answer.'));
        }, timeoutMs);

        request.setEncoding('utf8');
        request.on('response', (response) => {
          status = Number(response[':status']);
        });
        request.on('data', (chunk: string) => {
          if (text.length < 4096) text += chunk;
        });
        request.on('end', () => {
          clearTimeout(timer);
          resolve({ status, reason: reasonOf(text) });
        });
        request.on('error', (error) => {
          clearTimeout(timer);
          reject(error);
        });
        request.end(body);
      }),
    close: () => {
      for (const open of sessions.values()) open.close();

      sessions.clear();
    },
  };
};
