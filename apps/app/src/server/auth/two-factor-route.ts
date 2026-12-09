import {
  AUTH_ENDPOINTS,
  TwoFactorPasswordSchema,
  TwoFactorVerifyBackupSchema,
  TwoFactorVerifyTotpSchema,
} from '@visor/shared/auth/auth';
import { Hono } from 'hono';
import { renderSVG } from 'uqr';
import * as z from 'zod/mini';

import { jsonBody } from '~/lib/http/middleware.server';
import type { PublicEnv } from '~/lib/http/middleware.server';
import { json } from '~/lib/http/response.server';
import type { RateLimit } from '~/server/runtime/rate-limit';

import { passwordAttempt, tooManyAttempts } from './attempts';
import { copySetCookies } from './cookie-utils';
import type { ProfileAuthentication } from './service';
import { signedInOwner, signedInSession } from './signed-in-session';

const ErrorCodeSchema = z.object({ code: z.string() });

const BackupCodesSchema = z.object({ backupCodes: z.array(z.string()) });

const SetupSchema = z.extend(BackupCodesSchema, { totpURI: z.string().check(z.minLength(1)) });

const parseErrorCode = async (response: Response) => {
  try {
    return ErrorCodeSchema.safeParse(await response.json()).data?.code ?? '';
  } catch {
    return '';
  }
};

const twoFactorErrorResponse = async (response: Response) => {
  const headers = copySetCookies(response);

  if (response.status >= 500) {
    return json(500, { error: 'Two-factor authentication is temporarily unavailable.' }, headers);
  }

  const code = await parseErrorCode(response);

  if (code === 'INVALID_PASSWORD') {
    return json(401, { code: 'incorrect-password', error: 'Password is incorrect.' }, headers);
  }

  if (code === 'ACCOUNT_TEMPORARILY_LOCKED' || code === 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE') {
    return json(429, { error: 'Too many failed verification attempts. Try again later.' }, headers);
  }

  if (code === 'INVALID_TWO_FACTOR_COOKIE') {
    return json(401, { error: 'Two-factor session expired. Sign in again.' }, headers);
  }

  if (code === 'CODE_ALREADY_USED') {
    return json(401, { error: 'That code was already used. Wait for the next one.' }, headers);
  }

  if (code === 'INVALID_CODE' || code === 'INVALID_BACKUP_CODE') {
    return json(401, { error: 'Invalid verification code.' }, headers);
  }

  if (code === 'TOTP_ALREADY_ENABLED') {
    return json(409, { error: 'Two-factor authentication is already enabled.' }, headers);
  }

  if (
    code === 'TOTP_NOT_ENABLED' ||
    code === 'TWO_FACTOR_NOT_ENABLED' ||
    code === 'BACKUP_CODES_NOT_ENABLED'
  ) {
    return json(400, { error: 'Two-factor authentication is not enabled.' }, headers);
  }

  return json(
    response.status === 401 ? 401 : 400,
    { error: 'Two-factor verification failed.' },
    headers,
  );
};

type TwoFactorRoute = {
  auth: ProfileAuthentication;
  attempts: RateLimit;
  closeStreams: () => void;
};

const attempt = async (attempts: RateLimit, key: string, check: () => Promise<Response>) => {
  if (!attempts.take(key)) return { refused: tooManyAttempts() };

  const response = await check();

  if (!response.ok) return { refused: await twoFactorErrorResponse(response) };

  attempts.forget(key);

  return { response };
};

const codeAttempt = (address: string) => `two-factor-code:${address}`;

const handleSetup = async (
  request: Request,
  { auth, attempts }: TwoFactorRoute,
  address: string,
  password: string,
) => {
  const metadata = await auth.metadata(request.headers);

  if (!metadata.passwordConfigured) {
    return json(409, {
      error: 'Configure an owner password before enabling two-factor authentication.',
    });
  }

  const { response, refused } = await attempt(attempts, passwordAttempt(address), () =>
    auth.setupTwoFactor(request.headers, password, request.signal),
  );

  if (refused) return refused;

  const { data } = SetupSchema.safeParse(await response.json());

  if (!data) return json(500, { error: 'Two-factor setup returned an incomplete response.' });

  return json(
    200,
    {
      totpURI: data.totpURI,
      qrSvg: renderSVG(data.totpURI),
      backupCodes: data.backupCodes,
    },
    copySetCookies(response),
  );
};

const handleVerify = async (
  { auth, attempts }: TwoFactorRoute,
  address: string,
  verify: () => Promise<Response>,
) => {
  const { response, refused } = await attempt(attempts, codeAttempt(address), verify);

  if (refused) return refused;

  return json(200, await signedInSession(auth), copySetCookies(response));
};

const handleDisable = async (
  request: Request,
  { auth, attempts, closeStreams }: TwoFactorRoute,
  address: string,
  password: string,
) => {
  const { response, refused } = await attempt(attempts, passwordAttempt(address), () =>
    auth.disableTwoFactor(request.headers, password, request.signal),
  );

  if (refused) return refused;

  closeStreams();

  return json(200, { disabled: true }, copySetCookies(response));
};

const handleRegenerateBackupCodes = async (
  request: Request,
  { auth, attempts }: TwoFactorRoute,
  address: string,
  password: string,
) => {
  const { response, refused } = await attempt(attempts, passwordAttempt(address), () =>
    auth.regenerateBackupCodes(request.headers, password, request.signal),
  );

  if (refused) return refused;

  const { data } = BackupCodesSchema.safeParse(await response.json());

  if (!data) return json(500, { error: 'Backup codes could not be generated.' });

  return json(200, { backupCodes: data.backupCodes }, copySetCookies(response));
};

const passwordBody = jsonBody(TwoFactorPasswordSchema, {
  message: 'Provide your current password.',
});

export const createTwoFactorRoutes = (
  auth: ProfileAuthentication,
  closeStreams: () => void,
  attempts: RateLimit,
) => {
  const route = { auth, attempts, closeStreams };

  return new Hono<PublicEnv>()
    .post(
      AUTH_ENDPOINTS.twoFactorSetup,
      signedInOwner(auth, 'Sign in to enable two-factor authentication.'),
      passwordBody,
      (c) => handleSetup(c.req.raw, route, c.env.address, c.req.valid('json').password),
    )
    .post(
      AUTH_ENDPOINTS.twoFactorVerifyTotp,
      jsonBody(TwoFactorVerifyTotpSchema, { message: 'Enter the 6-digit verification code.' }),
      (c) =>
        handleVerify(route, c.env.address, () =>
          auth.verifyTotp(c.req.raw.headers, c.req.valid('json'), c.req.raw.signal),
        ),
    )
    .post(
      AUTH_ENDPOINTS.twoFactorVerifyBackup,
      jsonBody(TwoFactorVerifyBackupSchema, { message: 'Enter a valid backup code.' }),
      (c) =>
        handleVerify(route, c.env.address, () =>
          auth.verifyBackupCode(c.req.raw.headers, c.req.valid('json'), c.req.raw.signal),
        ),
    )
    .post(
      AUTH_ENDPOINTS.twoFactorDisable,
      signedInOwner(auth, 'Sign in to disable two-factor authentication.'),
      passwordBody,
      (c) => handleDisable(c.req.raw, route, c.env.address, c.req.valid('json').password),
    )
    .post(
      AUTH_ENDPOINTS.twoFactorBackupCodes,
      signedInOwner(auth, 'Sign in to regenerate backup codes.'),
      passwordBody,
      (c) =>
        handleRegenerateBackupCodes(c.req.raw, route, c.env.address, c.req.valid('json').password),
    );
};
