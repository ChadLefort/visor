import type { OAuthCredential } from '@earendil-works/pi-ai';

// A public client identifier, not a secret.
export const CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
export const SIGN_IN = 'Sign in again under Settings, Image generation.';

const TOKEN_URL = 'https://auth.openai.com/oauth/token';
const AUTH_CLAIM = 'https://api.openai.com/auth';
const TOKEN_TIMEOUT_MS = 30_000;

/** The ChatGPT account a sign-in belongs to, which the image request has to name. */
export const accountIdOf = (token: string) => {
  try {
    const claims: unknown = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'),
    );

    const account = (claims as Record<string, { chatgpt_account_id?: unknown } | undefined>)[
      AUTH_CLAIM
    ]?.chatgpt_account_id;

    if (typeof account === 'string' && /^[\w-]{1,128}$/.test(account)) return account;
  } catch {
    // Reported below, without anything from the token.
  }

  throw new Error(`The image sign-in has no ChatGPT account. ${SIGN_IN}`);
};

type TokenResponse = { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };

export type Send = (url: string, init: RequestInit) => Promise<Response>;

/** Trades a sign-in code or a refresh token for fresh tokens. Nothing from the exchange is shown. */
export const requestTokens = async (
  body: URLSearchParams,
  signal: AbortSignal | undefined,
  send: Send = fetch,
): Promise<OAuthCredential> => {
  const failed = new Error(`The image sign-in didn't go through. ${SIGN_IN}`);

  const response = await send(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
    redirect: 'error',
    signal: AbortSignal.any([AbortSignal.timeout(TOKEN_TIMEOUT_MS), ...(signal ? [signal] : [])]),
  }).catch(() => {
    throw failed;
  });

  const data = (await response
    .json()
    .catch(
      () => /* Invalid token JSON follows the generic sign-in failure path below. */ ({}),
    )) as TokenResponse;

  if (
    !response.ok ||
    typeof data.access_token !== 'string' ||
    typeof data.refresh_token !== 'string' ||
    typeof data.expires_in !== 'number'
  )
    throw failed;

  return {
    type: 'oauth',
    access: data.access_token,
    refresh: data.refresh_token,
    expires: Date.now() + data.expires_in * 1000,
    accountId: accountIdOf(data.access_token),
  };
};
