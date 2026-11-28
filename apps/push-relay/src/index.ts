import {
  APNS_RELAY_PUSH_PATH,
  type ApnsEnvironment,
  type ApnsRelayRequest,
  ApnsRelayRequestSchema,
} from '@visor/shared/push';

/** A Cloudflare Workers rate limiting binding, as `ratelimits` in wrangler.jsonc declares it. */
export type RateLimit = { limit: (options: { key: string }) => Promise<{ success: boolean }> };

export type RelayEnv = {
  APNS_KEY?: string;
  APNS_KEY_ID?: string;
  APNS_TEAM_ID?: string;
  APNS_TOPIC?: string;
  IP_LIMIT?: RateLimit;
  TOKEN_LIMIT?: RateLimit;
};

type RelayOptions = {
  fetch?: typeof fetch;
  now?: () => number;
};

type SigningConfig = {
  key: string;
  keyId: string;
  teamId: string;
  topic: string;
};

type RelayConfig = SigningConfig & { ipLimit: RateLimit; tokenLimit: RateLimit };

const HOSTS: Record<ApnsEnvironment, string> = {
  production: 'api.push.apple.com',
  development: 'api.sandbox.push.apple.com',
};

const OTHER_ENVIRONMENT: Record<ApnsEnvironment, ApnsEnvironment> = {
  production: 'development',
  development: 'production',
};

const MAX_BODY_BYTES = 8 * 1024;
const TOKEN_REUSE_MS = 50 * 60_000;
const APNS_TIMEOUT_MS = 10_000;

const encoder = new TextEncoder();

const toBase64Url = (bytes: Uint8Array) => {
  let binary = '';

  for (const byte of bytes) binary += String.fromCharCode(byte);

  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
};

const encodeJson = (value: unknown) => toBase64Url(encoder.encode(JSON.stringify(value)));

const pemToDer = (pem: string): Uint8Array<ArrayBuffer> => {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/g, '')
    .replace(/-----END [^-]+-----/g, '')
    .replace(/\s+/g, '');

  const binary = atob(body);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));

  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);

  return bytes;
};

// Without its rate limits the relay would sign for anyone as fast as they ask, so it needs both.
const relayConfig = (env: RelayEnv): RelayConfig | undefined => {
  const key = env.APNS_KEY?.trim();
  const keyId = env.APNS_KEY_ID?.trim();
  const teamId = env.APNS_TEAM_ID?.trim();
  const topic = env.APNS_TOPIC?.trim();
  const { IP_LIMIT: ipLimit, TOKEN_LIMIT: tokenLimit } = env;

  return key && keyId && teamId && topic && ipLimit && tokenLimit
    ? { key, keyId, teamId, topic, ipLimit, tokenLimit }
    : undefined;
};

const hex = (buffer: ArrayBuffer) =>
  [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

const collapseHeader = async (id: string) => {
  const bytes = encoder.encode(id);

  if (bytes.byteLength <= 64) return id;

  return hex(await crypto.subtle.digest('SHA-256', bytes));
};

const parseReason = (text: string): string | undefined => {
  try {
    const body: unknown = JSON.parse(text);

    return typeof body === 'object' && body !== null && 'reason' in body
      ? String(body.reason)
      : undefined;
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
      )
        return cached.token;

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
const refuseUnread = (request: Request) => {
  if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? ''))
    return refusal(415, 'Send JSON.');

  const declared = request.headers.get('content-length') ?? '';

  if (!/^\d+$/.test(declared)) return refusal(411, 'Send a Content-Length.');

  return Number(declared) > MAX_BODY_BYTES ? TOO_LARGE() : undefined;
};

const parsePushBody = async (
  request: Request,
): Promise<{ ok: true; data: ApnsRelayRequest } | { ok: false; response: Response }> => {
  const text = await request.text();

  if (encoder.encode(text).byteLength > MAX_BODY_BYTES) return { ok: false, response: TOO_LARGE() };

  let raw: unknown;

  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, response: refusal(400, 'Invalid JSON body.') };
  }

  const parsed = ApnsRelayRequestSchema.safeParse(raw);

  if (!parsed.success) return { ok: false, response: refusal(400, 'Invalid APNs relay payload.') };

  return { ok: true, data: parsed.data };
};

export const createRelayHandler = (options: RelayOptions = {}) => {
  const now = options.now ?? (() => Date.now());
  const send = options.fetch ?? fetch;
  const tokens = createTokenCache(now);

  return {
    fetch: async (request: Request, env: RelayEnv): Promise<Response> => {
      const url = new URL(request.url);

      if (request.method === 'GET' && url.pathname === `${APNS_RELAY_PUSH_PATH}/health`)
        return Response.json({ ok: true, configured: Boolean(relayConfig(env)) });

      if (request.method !== 'POST' || url.pathname !== APNS_RELAY_PUSH_PATH)
        return refusal(404, 'Not found.');

      const config = relayConfig(env);

      if (!config) return refusal(503, 'APNs relay is not configured.');

      // Cloudflare sets this on every request it passes on; anything without it shares one budget.
      const caller = request.headers.get('cf-connecting-ip') ?? 'unknown';

      if (!(await config.ipLimit.limit({ key: caller })).success) return TOO_MANY();

      const unread = refuseUnread(request);

      if (unread) return unread;

      const body = await parsePushBody(request);

      if (!body.ok) return body.response;

      const { environment, type, payload, collapseId } = body.data;
      const token = body.data.token.toLowerCase();

      if (!(await config.tokenLimit.limit({ key: token })).success) return TOO_MANY();

      const bearer = await tokens.get(config);
      const topic =
        type === 'liveactivity' ? `${config.topic}.push-type.liveactivity` : config.topic;

      const headers: Record<string, string> = {
        authorization: `bearer ${bearer}`,
        'content-type': 'application/json',
        'apns-topic': topic,
        'apns-push-type': type,
        'apns-priority': '10',
        'apns-expiration': String(Math.floor(now() / 1000) + 24 * 60 * 60),
      };

      if (collapseId) headers['apns-collapse-id'] = await collapseHeader(collapseId);

      const serialized = JSON.stringify(payload);

      const postToApns = async (target: ApnsEnvironment) => {
        const upstream = await send(`https://${HOSTS[target]}/3/device/${token}`, {
          method: 'POST',
          headers,
          body: serialized,
          signal: AbortSignal.timeout(APNS_TIMEOUT_MS),
        });

        const reason = parseReason(await upstream.text());

        if (reason === 'ExpiredProviderToken' || reason === 'InvalidProviderToken') tokens.clear();

        return { status: upstream.status, reason, environment: target };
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
          environment: result.environment,
        });
      } catch {
        return refusal(502, 'APNs could not be reached.');
      }
    },
  };
};

export default createRelayHandler();
