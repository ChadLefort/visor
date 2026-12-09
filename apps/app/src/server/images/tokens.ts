import type { OAuthCredential } from '@earendil-works/pi-ai';
import * as z from 'zod/mini';

import { jwtClaims } from '~/server/connectors/jwt-claims';

// A public client identifier, not a secret.
export const CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
export const SIGN_IN = 'Sign in again under Settings, Image generation.';

const TOKEN_URL = 'https://auth.openai.com/oauth/token';
const AUTH_CLAIM = 'https://api.openai.com/auth';
const TOKEN_TIMEOUT_MS = 30_000;

const ClaimsSchema = z.object({
  [AUTH_CLAIM]: z.object({ chatgpt_account_id: z.string().check(z.regex(/^[\w-]{1,128}$/)) }),
});

const TokenResponseSchema = z.object({
  access_token: z.string(),
  refresh_token: z.string(),
  expires_in: z.number(),
});

export const accountIdOf = (token: string) => {
  const claims = jwtClaims(token, ClaimsSchema);

  if (!claims) throw new Error(`The image sign-in has no ChatGPT account. ${SIGN_IN}`);

  return claims[AUTH_CLAIM].chatgpt_account_id;
};

export const requestTokens = async (
  body: URLSearchParams,
  signal: AbortSignal | undefined,
): Promise<OAuthCredential> => {
  const failed = new Error(`The image sign-in didn't go through. ${SIGN_IN}`);

  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
    redirect: 'error',
    signal: AbortSignal.any([AbortSignal.timeout(TOKEN_TIMEOUT_MS), ...(signal ? [signal] : [])]),
  }).catch(() => {
    throw failed;
  });

  const parsed = TokenResponseSchema.safeParse(await response.json().catch(() => undefined));

  if (!response.ok || !parsed.success) throw failed;

  const { data } = parsed;

  return {
    type: 'oauth',
    access: data.access_token,
    refresh: data.refresh_token,
    expires: Date.now() + data.expires_in * 1000,
    accountId: accountIdOf(data.access_token),
  };
};
