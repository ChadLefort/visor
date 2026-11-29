import {
  AUTH_ENDPOINTS,
  TwoFactorPasswordSchema,
  TwoFactorVerifyBackupSchema,
  TwoFactorVerifyTotpSchema,
} from '@visor/shared/auth';
import { Hono } from 'hono';
import { renderSVG } from 'uqr';
import * as z from 'zod/mini';

import type { PublicEnv } from '~/lib/http/middleware.server';
import { json, readBody } from '~/lib/http/response.server';

import { passwordAttempt, tooManyAttempts } from './attempts';
import type { Attempts } from './attempts';
import { copySetCookies } from './cookie-utils';
import type { ProfileAuthentication } from './service';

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

const ownerSessionBody = (auth: ProfileAuthentication) => ({
  authenticated: true,
  requiresAuth: true,
  owner: auth.owner,
});

type TwoFactorRoute = {
  auth: ProfileAuthentication;
  attempts: Attempts;
  closeStreams: () => void;
};

const counted = async (attempts: Attempts, key: string, check: () => Promise<Response>) => {
  if (!attempts.take(key)) return { limited: tooManyAttempts() };

  const response = await check();

  if (response.ok) attempts.forget(key);

  return { response };
};

const codeAttempt = (address: string) => `two-factor-code:${address}`;

const handleSetup = async (
  request: Request,
  { auth, attempts }: TwoFactorRoute,
  address: string,
) => {
  if (!(await auth.session(request.headers, request.signal))) {
    return json(401, { error: 'Sign in to enable two-factor authentication.' });
  }

  const parsed = TwoFactorPasswordSchema.safeParse(await readBody(request));

  if (!parsed.success) return json(400, { error: 'Provide your current password.' });

  const metadata = await auth.metadata(request.headers);

  if (!metadata.passwordConfigured) {
    return json(409, {
      error: 'Configure an owner password before enabling two-factor authentication.',
    });
  }

  const { response, limited } = await counted(attempts, passwordAttempt(address), () =>
    auth.setupTwoFactor(request.headers, parsed.data.password, request.signal),
  );

  if (limited) return limited;

  if (!response.ok) return twoFactorErrorResponse(response);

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

const handleVerifyTotp = async (
  request: Request,
  { auth, attempts }: TwoFactorRoute,
  address: string,
) => {
  const parsed = TwoFactorVerifyTotpSchema.safeParse(await readBody(request));

  if (!parsed.success) return json(400, { error: 'Enter the 6-digit verification code.' });

  const { response, limited } = await counted(attempts, codeAttempt(address), () =>
    auth.verifyTotp(request.headers, parsed.data, request.signal),
  );

  if (limited) return limited;

  if (!response.ok) return twoFactorErrorResponse(response);

  return json(200, ownerSessionBody(auth), copySetCookies(response));
};

const handleVerifyBackupCode = async (
  request: Request,
  { auth, attempts }: TwoFactorRoute,
  address: string,
) => {
  const parsed = TwoFactorVerifyBackupSchema.safeParse(await readBody(request));

  if (!parsed.success) return json(400, { error: 'Enter a valid backup code.' });

  const { response, limited } = await counted(attempts, codeAttempt(address), () =>
    auth.verifyBackupCode(request.headers, parsed.data, request.signal),
  );

  if (limited) return limited;

  if (!response.ok) return twoFactorErrorResponse(response);

  return json(200, ownerSessionBody(auth), copySetCookies(response));
};

const handleDisable = async (
  request: Request,
  { auth, attempts, closeStreams }: TwoFactorRoute,
  address: string,
) => {
  if (!(await auth.session(request.headers, request.signal))) {
    return json(401, { error: 'Sign in to disable two-factor authentication.' });
  }

  const parsed = TwoFactorPasswordSchema.safeParse(await readBody(request));

  if (!parsed.success) return json(400, { error: 'Provide your current password.' });

  const { response, limited } = await counted(attempts, passwordAttempt(address), () =>
    auth.disableTwoFactor(request.headers, parsed.data.password, request.signal),
  );

  if (limited) return limited;

  if (!response.ok) return twoFactorErrorResponse(response);

  closeStreams();

  return json(200, { disabled: true }, copySetCookies(response));
};

const handleRegenerateBackupCodes = async (
  request: Request,
  { auth, attempts }: TwoFactorRoute,
  address: string,
) => {
  if (!(await auth.session(request.headers, request.signal))) {
    return json(401, { error: 'Sign in to regenerate backup codes.' });
  }

  const parsed = TwoFactorPasswordSchema.safeParse(await readBody(request));

  if (!parsed.success) return json(400, { error: 'Provide your current password.' });

  const { response, limited } = await counted(attempts, passwordAttempt(address), () =>
    auth.regenerateBackupCodes(request.headers, parsed.data.password, request.signal),
  );

  if (limited) return limited;

  if (!response.ok) return twoFactorErrorResponse(response);

  const { data } = BackupCodesSchema.safeParse(await response.json());

  if (!data) return json(500, { error: 'Backup codes could not be generated.' });

  return json(200, { backupCodes: data.backupCodes }, copySetCookies(response));
};

export const createTwoFactorRoutes = (
  auth: ProfileAuthentication,
  closeStreams: () => void,
  attempts: Attempts,
) => {
  const route = { auth, attempts, closeStreams };

  return new Hono<PublicEnv>()
    .post('/api/auth/two-factor/setup', (c) => handleSetup(c.req.raw, route, c.env.address))
    .post(AUTH_ENDPOINTS.twoFactorVerifyTotp, (c) =>
      handleVerifyTotp(c.req.raw, route, c.env.address),
    )
    .post(AUTH_ENDPOINTS.twoFactorVerifyBackup, (c) =>
      handleVerifyBackupCode(c.req.raw, route, c.env.address),
    )
    .post('/api/auth/two-factor/disable', (c) => handleDisable(c.req.raw, route, c.env.address))
    .post('/api/auth/two-factor/backup-codes', (c) =>
      handleRegenerateBackupCodes(c.req.raw, route, c.env.address),
    );
};
