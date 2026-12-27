import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';

export const totpCode = (totpURI: string, stepsAway = 0) => {
  const secret = new URL(totpURI).searchParams.get('secret');

  if (!secret) throw new Error('The TOTP URI has no secret.');

  return createOTP(base32.decode(secret)).hotp(Math.floor(Date.now() / 30_000) + stepsAway);
};
