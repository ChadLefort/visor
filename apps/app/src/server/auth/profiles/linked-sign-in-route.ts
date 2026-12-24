import { isSafeNext } from '@visor/shared/link/link';

import type { ProfileAuthentication } from '../service';

const CLAIM = /^[\w-]{43}$/;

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
    const response = await auth.redeemLinkedClaim(request.headers, claim, request.signal);

    if (response.ok) {
      for (const cookie of response.headers.getSetCookie()) headers.append('Set-Cookie', cookie);
    }
  }

  return new Response(null, { status: 303, headers });
};
