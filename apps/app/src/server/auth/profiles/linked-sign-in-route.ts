import { isSafeNext } from '@visor/shared/link';

import type { ProfileAuthentication } from '../service';

const CLAIM = /^[\w-]{43}$/;

/**
 * Opens the app signed in with a one-time claim a linked instance asked for. Without a good one it
 * still opens the app, which then asks for the password.
 */
export const handleLinkedSignIn = async (
  request: Request,
  auth: Pick<ProfileAuthentication, 'redeemLinkedClaim'>,
) => {
  const search = new URL(request.url).searchParams;
  const claim = search.get('claim') ?? '';
  // Only a page of this app, like a chat; anything else opens it at home.
  const next = search.get('next') ?? '';

  const headers = new Headers({
    Location: isSafeNext(next) ? next : '/',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
  });

  if (CLAIM.test(claim)) {
    const response = await auth.redeemLinkedClaim(claim, request.signal);

    if (response.ok)
      for (const cookie of response.headers.getSetCookie()) headers.append('Set-Cookie', cookie);
  }

  return new Response(null, { status: 303, headers });
};
