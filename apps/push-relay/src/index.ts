import {
  ALERT_PLACEHOLDER,
  APNS_RELAY_CHALLENGE_PATH,
  APNS_RELAY_PUSH_PATH,
  APNS_RELAY_REGISTER_PATH,
  ApnsRelayRequestSchema,
  AppAttestRegisterSchema,
  PUSH_ENVELOPE,
} from '@visor/shared/notifications/push';
import type {
  ApnsEnvironment,
  ApnsRelayRequest,
  AppAttestChallenge,
  AppAttestCredential,
} from '@visor/shared/notifications/push';
import * as z from 'zod/mini';

import { APPLE_APP_ATTESTATION_ROOT, verifyAttestation } from './app-attest';
import {
  challengeIsFresh,
  createChallenge,
  credentialFor,
  credentialIsValid,
  fromBase64,
  toBase64Url,
} from './credentials';

export type RateLimit = { limit: (options: { key: string }) => Promise<{ success: boolean }> };

export type RelayEnv = {
  APNS_KEY?: string;
  APNS_KEY_ID?: string;
  APNS_TEAM_ID?: string;
  APNS_TOPIC?: string;
  APP_ID?: string;
  RELAY_SECRET?: string;
  IP_LIMIT?: RateLimit;
  TOKEN_LIMIT?: RateLimit;
};

type RelayOptions = {
  fetch?: typeof fetch;
  now?: () => number;
  appAttestRoot?: string;
};

type SigningConfig = {
  key: string;
  keyId: string;
  teamId: string;
  topic: string;
};

type RelayConfig = SigningConfig & {
  appId: string;
  secret: string;
  ipLimit: RateLimit;
  tokenLimit: RateLimit;
};

const HOSTS: Record<ApnsEnvironment, string> = {
  production: 'api.push.apple.com',
  development: 'api.sandbox.push.apple.com',
};

const OTHER_ENVIRONMENT: Record<ApnsEnvironment, ApnsEnvironment> = {
  production: 'development',
  development: 'production',
};

const MAX_PUSH_BYTES = 8 * 1024;
// An attestation carries two certificates and a receipt, about 5 KB, which base64 makes 7.
const MAX_REGISTER_BYTES = 16 * 1024;
const TOKEN_REUSE_MS = 50 * 60_000;
const APNS_TIMEOUT_MS = 10_000;

const encoder = new TextEncoder();

const encodeJson = (value: unknown) => toBase64Url(encoder.encode(JSON.stringify(value)));

const pemToDer = (pem: string) =>
  fromBase64(
    pem
      .replaceAll(/-----BEGIN [^-]+-----/g, '')
      .replaceAll(/-----END [^-]+-----/g, '')
      .replaceAll(/\s+/g, ''),
  );

const MIN_SECRET_LENGTH = 32;

// Without its rate limits the relay would answer anyone as fast as they ask, so it needs both, and
// without its secret it could tell no phone it attested from any other caller.
const relayConfig = (env: RelayEnv): RelayConfig | undefined => {
  const key = env.APNS_KEY?.trim();
  const keyId = env.APNS_KEY_ID?.trim();
  const teamId = env.APNS_TEAM_ID?.trim();
  const topic = env.APNS_TOPIC?.trim();
  const appId = env.APP_ID?.trim();
  const secret = env.RELAY_SECRET?.trim();
  const { IP_LIMIT: ipLimit, TOKEN_LIMIT: tokenLimit } = env;

  return key &&
    keyId &&
    teamId &&
    topic &&
    appId &&
    secret &&
    secret.length >= MIN_SECRET_LENGTH &&
    ipLimit &&
    tokenLimit
    ? { key, keyId, teamId, topic, appId, secret, ipLimit, tokenLimit }
    : undefined;
};

const hex = (buffer: ArrayBuffer) =>
  [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

const collapseHeader = async (secret: string, token: string, id: string) => {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );

  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(`collapse ${token} ${id}`)));
};

const ReasonSchema = z.object({ reason: z.string() });

const parseReason = (text: string): string | undefined => {
  try {
    const body = ReasonSchema.safeParse(JSON.parse(text));

    return body.success ? body.data.reason : undefined;
  } catch {
    return undefined;
  }
};

const createTokenCache = (now: () => number) => {
  let cached:
    { key: string; keyId: string; teamId: string; issuedAt: number; token: string } | undefined;

  return {
    get: async (config: SigningConfig) => {
      const time = now();

      if (
        cached &&
        cached.key === config.key &&
        cached.keyId === config.keyId &&
        cached.teamId === config.teamId &&
        time - cached.issuedAt < TOKEN_REUSE_MS
      ) {
        return cached.token;
      }

      const cryptoKey = await crypto.subtle.importKey(
        'pkcs8',
        pemToDer(config.key),
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['sign'],
      );

      const unsigned = `${encodeJson({ alg: 'ES256', kid: config.keyId })}.${encodeJson({
        iss: config.teamId,
        iat: Math.floor(time / 1000),
      })}`;

      // Web Crypto ECDSA returns raw IEEE P1363 (r || s), which JWS ES256 expects.
      const signature = await crypto.subtle.sign(
        { name: 'ECDSA', hash: 'SHA-256' },
        cryptoKey,
        encoder.encode(unsigned),
      );

      const token = `${unsigned}.${toBase64Url(new Uint8Array(signature))}`;

      cached = {
        key: config.key,
        keyId: config.keyId,
        teamId: config.teamId,
        issuedAt: time,
        token,
      };

      return token;
    },
    clear: () => {
      cached = undefined;
    },
  };
};

const refusal = (status: number, error: string) => Response.json({ error }, { status });

const TOO_LARGE = () => refusal(413, 'Payload too large.');
const TOO_MANY = () => refusal(429, 'Too many pushes. Try again in a minute.');

// Checked before a byte of the body is read. A browser page can post text or a form to another
// site without asking, but JSON makes it ask first, and the relay never says yes.
const refuseUnread = (request: Request, maxBytes: number) => {
  if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) {
    return refusal(415, 'Send JSON.');
  }

  const declared = request.headers.get('content-length') ?? '';

  if (!/^\d+$/.test(declared)) return refusal(411, 'Send a Content-Length.');

  return Number(declared) > maxBytes ? TOO_LARGE() : undefined;
};

const readBody = async <T>(
  request: Request,
  schema: { safeParse: (raw: unknown) => { success: true; data: T } | { success: false } },
  maxBytes: number,
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> => {
  const unread = refuseUnread(request, maxBytes);

  if (unread) return { ok: false, response: unread };

  const text = await request.text();

  if (encoder.encode(text).byteLength > maxBytes) return { ok: false, response: TOO_LARGE() };

  let raw: unknown;

  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, response: refusal(400, 'Invalid JSON body.') };
  }

  const parsed = schema.safeParse(raw);

  return parsed.success
    ? { ok: true, data: parsed.data }
    : { ok: false, response: refusal(400, 'That is not a request this relay takes.') };
};

const sha256 = async (text: string) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));

type Handle = (request: Request, config: RelayConfig) => Promise<Response>;

type Context = {
  now: () => number;
  send: typeof fetch;
  tokens: ReturnType<typeof createTokenCache>;
  root: string;
};

const challengeRoute =
  ({ now }: Context): Handle =>
  async (_request, config) =>
    Response.json({
      challenge: await createChallenge(config.secret, now()),
    } satisfies AppAttestChallenge);

// The key was attested over the challenge, token and environment, so a credential for one device
// token can't be had with another's attestation.
const registerRoute =
  ({ now, root }: Context): Handle =>
  async (request, config) => {
    const body = await readBody(request, AppAttestRegisterSchema, MAX_REGISTER_BYTES);

    if (!body.ok) return body.response;

    const { keyId, attestation, challenge, token, environment } = body.data;

    if (!(await challengeIsFresh(config.secret, challenge, now()))) {
      return refusal(401, 'Ask for a new challenge.');
    }

    const attested = await verifyAttestation({
      attestation: fromBase64(attestation),
      keyId: fromBase64(keyId),
      clientDataHash: await sha256(`${challenge}${token}${environment}`),
      appId: config.appId,
      root,
      now: new Date(now()),
    });

    if (!attested) return refusal(401, 'This is not Visor on an Apple device.');

    return Response.json({
      credential: await credentialFor(config.secret, token.toLowerCase(), environment, now()),
    } satisfies AppAttestCredential);
  };

// An alert is sealed for the phone, whose service extension shows what it says; Apple sees the
// placeholder, and nothing a caller wrote reaches the phone's userInfo unsealed.
const apnsPayload = (push: ApnsRelayRequest) => {
  if (push.type === 'alert') {
    return {
      aps: {
        alert: { title: ALERT_PLACEHOLDER.title, body: ALERT_PLACEHOLDER.body },
        sound: 'default',
        'mutable-content': 1,
      },
      [PUSH_ENVELOPE.field]: push.enc,
    };
  }

  if (push.type === 'background') {
    return {
      aps: { 'content-available': 1 },
      ...(push.enc ? { [PUSH_ENVELOPE.field]: push.enc } : {}),
    };
  }

  return push.payload;
};

const deliver = async (
  push: ApnsRelayRequest,
  config: RelayConfig,
  { now, send, tokens }: Context,
) => {
  const { environment, type, collapseId } = push;
  const token = push.token.toLowerCase();
  const topic = type === 'liveactivity' ? `${config.topic}.push-type.liveactivity` : config.topic;

  const headers: Record<string, string> = {
    authorization: `bearer ${await tokens.get(config)}`,
    'content-type': 'application/json',
    'apns-topic': topic,
    'apns-push-type': type,
    // oxlint-disable-next-line visor/comments
    // Apple takes a background push only at priority 5.
    'apns-priority': type === 'background' ? '5' : '10',
    'apns-expiration': String(Math.floor(now() / 1000) + 24 * 60 * 60),
  };

  if (collapseId) {
    headers['apns-collapse-id'] = await collapseHeader(config.secret, token, collapseId);
  }

  const serialized = JSON.stringify(apnsPayload(push));

  const postToApns = async (target: ApnsEnvironment) => {
    const upstream = await send(`https://${HOSTS[target]}/3/device/${token}`, {
      method: 'POST',
      headers,
      body: serialized,
      signal: AbortSignal.timeout(APNS_TIMEOUT_MS),
    });

    const reason = parseReason(await upstream.text());

    if (reason === 'ExpiredProviderToken' || reason === 'InvalidProviderToken') tokens.clear();

    return { status: upstream.status, reason };
  };

  try {
    let result = await postToApns(environment);

    // Release builds signed with a Development profile still receive sandbox tokens, so retry
    // once on the other APNs environment when Apple reports BadDeviceToken.
    if (result.status === 400 && result.reason === 'BadDeviceToken') {
      const retried = await postToApns(OTHER_ENVIRONMENT[environment]);

      if (retried.status === 200) result = retried;
    }

    return Response.json({
      status: result.status,
      ...(result.reason ? { reason: result.reason } : {}),
    });
  } catch {
    return refusal(502, 'APNs could not be reached.');
  }
};

const pushRoute =
  (context: Context): Handle =>
  async (request, config) => {
    const body = await readBody(request, ApnsRelayRequestSchema, MAX_PUSH_BYTES);

    if (!body.ok) return body.response;

    const push = body.data;
    const token = push.token.toLowerCase();
    // A Live Activity's token belongs to the phone it's on, which is what attested.
    const device = push.type === 'liveactivity' ? push.device.toLowerCase() : token;

    if (
      !(await credentialIsValid(
        config.secret,
        push.credential,
        device,
        push.environment,
        context.now(),
      ))
    ) {
      return refusal(401, 'This phone has no credential from this relay.');
    }

    // oxlint-disable-next-line visor/comments
    // Nothing ties a Live Activity's token to the phone that proved itself, so each push counts
    // against that phone as well as the token it goes to.
    for (const key of new Set([device, token])) {
      if (!(await config.tokenLimit.limit({ key })).success) return TOO_MANY();
    }

    return deliver(push, config, context);
  };

export const createRelayHandler = (options: RelayOptions = {}) => {
  const now = options.now ?? (() => Date.now());

  const context: Context = {
    now,
    send: options.fetch ?? fetch,
    tokens: createTokenCache(now),
    root: options.appAttestRoot ?? APPLE_APP_ATTESTATION_ROOT,
  };

  const routes: Record<string, Handle> = {
    [`GET ${APNS_RELAY_CHALLENGE_PATH}`]: challengeRoute(context),
    [`POST ${APNS_RELAY_REGISTER_PATH}`]: registerRoute(context),
    [`POST ${APNS_RELAY_PUSH_PATH}`]: pushRoute(context),
  };

  return {
    fetch: async (request: Request, env: RelayEnv): Promise<Response> => {
      const url = new URL(request.url);

      if (url.protocol !== 'https:') return refusal(403, 'Use HTTPS.');

      if (request.method === 'GET' && url.pathname === `${APNS_RELAY_PUSH_PATH}/health`) {
        return Response.json({ ok: true, configured: Boolean(relayConfig(env)) });
      }

      const handle = routes[`${request.method} ${url.pathname}`];

      if (!handle) return refusal(404, 'Not found.');

      const config = relayConfig(env);

      if (!config) return refusal(503, 'APNs relay is not configured.');

      // Cloudflare sets this on every request it passes on; anything without it shares one budget.
      const caller = request.headers.get('cf-connecting-ip') ?? 'unknown';

      if (!(await config.ipLimit.limit({ key: caller })).success) return TOO_MANY();

      return handle(request, config);
    },
  };
};

export default createRelayHandler();
