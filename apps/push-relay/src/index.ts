import {
  APNS_RELAY_PUSH_PATH,
  type ApnsEnvironment,
  type ApnsRelayRequest,
  ApnsRelayRequestSchema,
} from '@visor/shared/push';

export type RelayEnv = {
  APNS_KEY?: string;
  APNS_KEY_ID?: string;
  APNS_TEAM_ID?: string;
  APNS_TOPIC?: string;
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

const signingConfig = (env: RelayEnv): SigningConfig | undefined => {
  const key = env.APNS_KEY?.trim();
  const keyId = env.APNS_KEY_ID?.trim();
  const teamId = env.APNS_TEAM_ID?.trim();
  const topic = env.APNS_TOPIC?.trim();

  return key && keyId && teamId && topic ? { key, keyId, teamId, topic } : undefined;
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

const hasApsObject = (payload: Record<string, unknown>) =>
  typeof payload.aps === 'object' && payload.aps !== null && !Array.isArray(payload.aps);

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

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

const parsePushBody = async (
  request: Request,
): Promise<{ ok: true; data: ApnsRelayRequest } | { ok: false; response: Response }> => {
  const text = await request.text();

  if (encoder.encode(text).byteLength > MAX_BODY_BYTES)
    return { ok: false, response: jsonResponse({ error: 'Payload too large.' }, 413) };

  let raw: unknown;

  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, response: jsonResponse({ error: 'Invalid JSON body.' }, 400) };
  }

  const parsed = ApnsRelayRequestSchema.safeParse(raw);

  if (!parsed.success || !hasApsObject(parsed.data.payload))
    return { ok: false, response: jsonResponse({ error: 'Invalid APNs relay payload.' }, 400) };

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
        return jsonResponse({ ok: true, configured: Boolean(signingConfig(env)) });

      if (request.method !== 'POST' || url.pathname !== APNS_RELAY_PUSH_PATH)
        return jsonResponse({ error: 'Not found.' }, 404);

      const config = signingConfig(env);

      if (!config) return jsonResponse({ error: 'APNs relay is not configured.' }, 503);

      const body = await parsePushBody(request);

      if (!body.ok) return body.response;

      const { token, environment, type, payload, collapseId } = body.data;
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

        return jsonResponse({
          status: result.status,
          ...(result.reason ? { reason: result.reason } : {}),
        });
      } catch {
        return jsonResponse({ error: 'APNs could not be reached.' }, 502);
      }
    },
  };
};

export default createRelayHandler();
