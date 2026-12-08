import { readBoundedJson } from '@visor/shared/bounded-body';
import type { GoogleStatus } from '@visor/shared/integrations/google';
import * as z from 'zod';

import type { GoogleCredentials } from './config';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const TOKEN_INFO_URL = 'https://www.googleapis.com/oauth2/v3/tokeninfo';
const SCOPE_PREFIX = 'https://www.googleapis.com/auth/';
const ANSWER_BYTES = 64 * 1024;

type AccountOptions = {
  credentials: () => Promise<GoogleCredentials | undefined>;
  fetch?: typeof fetch;
  now?: () => number;
};

export type GoogleAccount = {
  /** A short-lived access token for `gws`, minted from the saved login and reused until it nears expiry. */
  token: (signal?: AbortSignal) => Promise<string>;
  check: () => Promise<GoogleStatus | undefined>;
  reset: () => void;
};

const Answer = { error: z.unknown().optional(), error_description: z.unknown().optional() };

const TokenSchema = z
  .object({
    ...Answer,
    access_token: z.string().optional().catch(undefined),
    expires_in: z.number().optional().catch(undefined),
  })
  .catch({});

const TokenInfoSchema = z
  .object({
    ...Answer,
    scope: z.unknown().optional(),
    email: z.string().optional().catch(undefined),
  })
  .catch({});

export const createGoogleAccount = ({
  credentials,
  fetch: request = fetch,
  now = Date.now,
}: AccountOptions): GoogleAccount => {
  let cached: { value: string; until: number } | undefined;
  // Moves on reset, so a token minted for the old login is never cached or handed out.
  let generation = 0;

  const mint = async (signal?: AbortSignal) => {
    const started = generation;
    const login = await credentials();

    if (!login) throw new Error('Set up Google under Connectors first.');

    const response = await request(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: login.clientId,
        client_secret: login.clientSecret,
        refresh_token: login.refreshToken,
        grant_type: 'refresh_token',
      }),
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
        : AbortSignal.timeout(15_000),
    });

    const body = TokenSchema.parse(
      await readBoundedJson(response.body, { limit: ANSWER_BYTES }).catch(
        () => /* A non-JSON token response follows the missing-token error path below. */ ({}),
      ),
    );

    if (!response.ok || body.access_token === undefined) {
      const reason = [body.error, body.error_description].filter(Boolean).join(': ');

      throw new Error(`Google turned down the saved login${reason ? ` (${String(reason)})` : ''}.`);
    }

    if (started !== generation) throw new Error('The Google login changed. Try again.');

    const seconds = body.expires_in ?? 3600;

    // A minute's margin, so a token never runs out partway through a command.
    cached = { value: body.access_token, until: now() + (seconds - 60) * 1000 };

    return body.access_token;
  };

  const token = async (signal?: AbortSignal) =>
    cached && now() < cached.until ? cached.value : mint(signal);

  return {
    token,
    check: async () => {
      if (!(await credentials())) return undefined;

      try {
        const url = new URL(TOKEN_INFO_URL);

        url.searchParams.set('access_token', await token());

        const response = await request(url, { signal: AbortSignal.timeout(15_000) });

        const info = TokenInfoSchema.parse(
          await readBoundedJson(response.body, { limit: ANSWER_BYTES }).catch(() => ({})),
        );

        // A token revoked since it was minted is turned down here, so the next one is minted fresh.
        if (!response.ok) {
          cached = undefined;

          const reason =
            typeof info.error_description === 'string' || typeof info.error_description === 'number'
              ? String(info.error_description)
              : typeof info.error === 'string' || typeof info.error === 'number'
                ? String(info.error)
                : String(response.status);

          throw new Error(`Google turned down the access token (${reason}).`);
        }

        const scopes = (typeof info.scope === 'string' ? info.scope : '')
          .split(' ')
          .filter(Boolean)
          .map((scope) => scope.replace(SCOPE_PREFIX, ''));

        return {
          connected: true,
          ...(info.email === undefined ? {} : { account: info.email }),
          scopes,
        };
      } catch (error) {
        return {
          connected: false,
          error: error instanceof Error ? error.message : 'Google did not answer.',
        };
      }
    },
    reset: () => {
      cached = undefined;
      generation += 1;
    },
  };
};
