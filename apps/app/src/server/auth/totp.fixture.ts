import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';

/** The code an authenticator app shows right now for a Better Auth TOTP setup URI. */
export const totpCode = (totpURI: string) => {
  const secret = new URL(totpURI).searchParams.get('secret');

  if (!secret) throw new Error('The TOTP URI has no secret.');

  return createOTP(base32.decode(secret)).totp();
};
