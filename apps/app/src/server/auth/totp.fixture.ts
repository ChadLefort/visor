import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';

/**
 * The code an authenticator app shows for a Better Auth TOTP setup URI, now or a step away. Each
 * code signs in once, so a test that needs a second one takes a neighbouring step's.
 */
export const totpCode = (totpURI: string, stepsAway = 0) => {
  const secret = new URL(totpURI).searchParams.get('secret');

  if (!secret) throw new Error('The TOTP URI has no secret.');

  return createOTP(base32.decode(secret)).hotp(Math.floor(Date.now() / 30_000) + stepsAway);
};
