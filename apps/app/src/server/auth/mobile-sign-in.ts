import { PkceCodeChallengeSchema } from '@visor/shared/auth/auth';
import type { AuthenticationSource } from '@visor/shared/auth/auth';
import { MOBILE_SSO_CALLBACK } from '@visor/shared/auth/oidc';

export type MobileClaim = {
  codeChallenge: string;
  source: Extract<AuthenticationSource, 'oidc' | 'passkey'>;
};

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

export const mobileCallbackUrl = (answer: { claim: string } | { error: string }) =>
  `https://${MOBILE_SSO_CALLBACK.host}${MOBILE_SSO_CALLBACK.path}?${new URLSearchParams(answer)}`;

export const mobileCallback = (answer: { claim: string } | { error: string }) =>
  redirectResponse(mobileCallbackUrl(answer));

export const pkceChallenge = (search: URLSearchParams) => {
  const challenge = search.get('code_challenge') ?? '';

  return search.get('code_challenge_method') === 'S256' &&
    PkceCodeChallengeSchema.safeParse(challenge).success
    ? challenge
    : undefined;
};
