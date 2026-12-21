import { MOBILE_SIGN_IN_ERROR_CODES, PkceCodeChallengeSchema } from '@visor/shared/auth/auth';
import type { AuthenticationSource } from '@visor/shared/auth/auth';
import {
  MOBILE_LOOPBACK_CALLBACK,
  MobileLoopbackCallbackSchema,
} from '@visor/shared/auth/mobile-callback';
import { MOBILE_SSO_CALLBACK } from '@visor/shared/auth/oidc';

import { json } from '~/lib/http/response.server';

export type MobileClaim = {
  codeChallenge: string;
  source: Extract<AuthenticationSource, 'oidc' | 'passkey'>;
};

type MobileStartRequest =
  { ok: true; codeChallenge: string; callback?: string } | { ok: false; response: Response };

export const redirectResponse = (
  location: string,
  cookies = new Headers(),
  status: 302 | 303 = 303,
) => {
  cookies.set('Location', location);
  cookies.set('Cache-Control', 'no-store');
  cookies.set('Referrer-Policy', 'no-referrer');

  return new Response(null, { status, headers: cookies });
};

export const mobileCallbackUrl = (
  answer: { claim: string } | { error: string },
  loopbackCallback?: string,
) => {
  const base = loopbackCallback
    ? MobileLoopbackCallbackSchema.parse(loopbackCallback)
    : `https://${MOBILE_SSO_CALLBACK.host}${MOBILE_SSO_CALLBACK.path}`;

  return `${base}?${new URLSearchParams(answer)}`;
};

export const mobileCallback = (
  answer: { claim: string } | { error: string },
  loopbackCallback?: string,
) => redirectResponse(mobileCallbackUrl(answer, loopbackCallback));

const pkceChallenge = (search: URLSearchParams) => {
  const challenges = search.getAll('code_challenge');
  const methods = search.getAll('code_challenge_method');

  if (challenges.length !== 1 || methods.length !== 1 || methods[0] !== 'S256') return undefined;

  const parsed = PkceCodeChallengeSchema.safeParse(challenges[0]);

  return parsed.success ? parsed.data : undefined;
};

export const parseMobileStartRequest = (search: URLSearchParams): MobileStartRequest => {
  const callbacks = search.getAll(MOBILE_LOOPBACK_CALLBACK.param);

  if (callbacks.length > 0) {
    const parsedCallback =
      callbacks.length === 1 ? MobileLoopbackCallbackSchema.safeParse(callbacks[0]) : undefined;

    if (!parsedCallback?.success) {
      return { ok: false, response: json(400, { error: 'Invalid sign-in callback.' }) };
    }

    const codeChallenge = pkceChallenge(search);

    if (!codeChallenge) {
      return { ok: false, response: json(400, { error: 'Invalid sign-in request.' }) };
    }

    return { ok: true, codeChallenge, callback: parsedCallback.data };
  }

  const codeChallenge = pkceChallenge(search);

  if (!codeChallenge) {
    return {
      ok: false,
      response: mobileCallback({ error: MOBILE_SIGN_IN_ERROR_CODES.invalidRequest }),
    };
  }

  return { ok: true, codeChallenge };
};
