import { expect, it, mock } from 'bun:test';

import { AuthenticationMetadataSchema } from '@visor/shared/auth/auth';
import type { AuthenticationMetadata } from '@visor/shared/auth/auth';
import { newPasswordProblem } from '@visor/shared/auth/owner-password';
import { ApiError } from '@visor/ui/api';
import * as z from 'zod/mini';

import {
  canChangeOwnerPassword,
  changeOwnerPassword,
  configureOwnerPassword,
  refreshAuthenticationMetadata,
  revokeOwnerLocalTrust,
} from './authentication';

const isAuthenticationMetadata = (value: unknown) =>
  z.validate(AuthenticationMetadataSchema, value);

const local: AuthenticationMetadata = {
  passwordConfigured: false,
  localTrust: 'enabled',
  authSource: 'trusted-local',
};

it('accepts exactly the three published nonsecret authentication fields, including unavailable and null states', () => {
  expect(isAuthenticationMetadata(local)).toBe(true);
  expect(isAuthenticationMetadata({ ...local, localTrust: 'unavailable', authSource: null })).toBe(
    true,
  );

  for (const malformed of [
    undefined,
    null,
    [],
    false,
    'enabled',
    {},
    { passwordConfigured: false, localTrust: 'enabled' },
    { ...local, passwordConfigured: 'false' },
    { ...local, localTrust: true },
    { ...local, localTrust: 'enrolled' },
    { ...local, authSource: 'native-approved' },
    { ...local, authSource: undefined },
    { ...local, token: 'fixture-not-a-real-token' },
    { ...local, sessionId: 'private-fixture' },
  ]) {
    expect(isAuthenticationMetadata(malformed)).toBe(false);
  }
});

it('uses the actual 12–128 password length bounds without trimming or changing the chosen password', async () => {
  expect(newPasswordProblem('')).toBe('Enter 12 to 128 characters.');
  expect(newPasswordProblem('x'.repeat(11))).toBe('Enter 12 to 128 characters.');
  expect(newPasswordProblem('x'.repeat(12))).toBeUndefined();
  expect(newPasswordProblem('x'.repeat(128))).toBeUndefined();
  expect(newPasswordProblem('x'.repeat(129))).toBe('Enter 12 to 128 characters.');

  const password = ' fixture chosen password ';
  const setPassword = mock(async (_password: string) => {});

  expect(await configureOwnerPassword(local, password, setPassword)).toMatchObject({
    status: 'completed',
  });
  expect(setPassword).toHaveBeenCalledTimes(1);
  expect(setPassword).toHaveBeenCalledWith(password);
  expect(local.passwordConfigured).toBe(false);
});

it('does not call missing or unauthorized password callbacks and leaves profile metadata unchanged', async () => {
  const setPassword = mock(async (_password: string) => {});

  for (const metadata of [
    null,
    { ...local, passwordConfigured: true },
    { ...local, authSource: 'password' as const },
    { ...local, localTrust: 'unavailable' as const },
  ]) {
    expect(
      await configureOwnerPassword(metadata, 'fixture-valid-password', setPassword),
    ).toMatchObject({ status: 'unavailable' });
  }

  expect(await configureOwnerPassword(local, 'fixture-valid-password')).toMatchObject({
    status: 'unavailable',
  });

  for (const password of ['', 'x'.repeat(11), 'x'.repeat(129)]) {
    expect(await configureOwnerPassword(local, password, setPassword)).toMatchObject({
      status: 'invalid-password',
    });
  }

  expect(setPassword).not.toHaveBeenCalled();
  expect(local).toEqual({
    passwordConfigured: false,
    localTrust: 'enabled',
    authSource: 'trusted-local',
  });
});

it('validates password changes and reports wrong-password and rate-limit failures', async () => {
  const metadata: AuthenticationMetadata = {
    ...local,
    passwordConfigured: true,
    authSource: 'password',
  };

  const change = mock(async (_current: string, _next: string) => {});

  expect(canChangeOwnerPassword(null)).toBe(false);
  expect(canChangeOwnerPassword({ ...metadata, authSource: null })).toBe(false);
  expect(canChangeOwnerPassword({ ...metadata, authSource: 'trusted-local' })).toBe(true);
  expect(await changeOwnerPassword(metadata, '', 'fixture-next-password', change)).toMatchObject({
    status: 'invalid-password',
  });
  expect(await changeOwnerPassword(metadata, 'old', 'short', change)).toMatchObject({
    status: 'invalid-password',
  });
  expect(await changeOwnerPassword(local, 'old', 'fixture-next-password', change)).toMatchObject({
    status: 'unavailable',
  });
  expect(change).not.toHaveBeenCalled();
  expect(await changeOwnerPassword(metadata, 'old', 'fixture-next-password', change)).toMatchObject(
    { status: 'completed' },
  );
  expect(change).toHaveBeenCalledWith('old', 'fixture-next-password');
  expect(
    await changeOwnerPassword(metadata, 'old', 'fixture-next-password', async () => {
      throw new ApiError('wrong', 400, 'incorrect-password');
    }),
  ).toMatchObject({ status: 'incorrect-password' });
  expect(
    await changeOwnerPassword(metadata, 'old', 'fixture-next-password', async () => {
      throw new ApiError('wait', 429);
    }),
  ).toMatchObject({ status: 'rate-limited' });
});

it('requires explicit revocation confirmation and a connected callback, including for password sessions', async () => {
  const revoke = mock(async () => {});

  expect(await revokeOwnerLocalTrust(local, false, revoke)).toMatchObject({
    status: 'confirmation-required',
  });
  expect(await revokeOwnerLocalTrust(local, true)).toMatchObject({ status: 'unavailable' });
  expect(await revokeOwnerLocalTrust(null, true, revoke)).toMatchObject({ status: 'unavailable' });
  expect(
    await revokeOwnerLocalTrust({ ...local, localTrust: 'disabled' }, true, revoke),
  ).toMatchObject({ status: 'unavailable' });
  expect(revoke).not.toHaveBeenCalled();
  expect(
    await revokeOwnerLocalTrust(
      { ...local, passwordConfigured: true, authSource: 'password' },
      true,
      revoke,
    ),
  ).toMatchObject({ status: 'completed' });
  expect(revoke).toHaveBeenCalledTimes(1);
  expect(revoke).toHaveBeenCalledWith();
  expect(local.localTrust).toBe('enabled');
});

it('does not report revocation completion before the real callback receipt resolves', async () => {
  let release: (() => void) | undefined;

  const receipt = new Promise<void>((resolve) => {
    release = resolve;
  });

  const revoke = mock(() => receipt);
  let settled = false;

  const result = revokeOwnerLocalTrust(local, true, revoke).then((value) => {
    settled = true;

    return value;
  });

  await Promise.resolve();
  expect(revoke).toHaveBeenCalledTimes(1);
  expect(settled).toBe(false);
  release?.();
  expect(await result).toMatchObject({ status: 'completed' });
});

it('treats damaged-proof revocation and password failures as unconfirmed without exposing raw errors or assuming disabled trust', async () => {
  const failure = new Error(
    'fixture private key path /private/fixture and secret must not be exposed',
  );

  const revoke = mock(async () => {
    throw failure;
  });

  const setPassword = mock(async (_password: string) => {
    throw failure;
  });

  expect(await revokeOwnerLocalTrust(local, true, revoke)).toEqual({ status: 'failed' });
  expect(await configureOwnerPassword(local, 'fixture-valid-password', setPassword)).toEqual({
    status: 'failed',
  });
  expect(revoke).toHaveBeenCalledTimes(1);
  expect(setPassword).toHaveBeenCalledTimes(1);
  expect(local).toEqual({
    passwordConfigured: false,
    localTrust: 'enabled',
    authSource: 'trusted-local',
  });
});

it('keeps metadata failures and unexpected password rejections distinct from incorrect passwords', async () => {
  const cause = new Error('fixture private failure');

  expect(
    await refreshAuthenticationMetadata(async () => {
      throw cause;
    }),
  ).toEqual({ status: 'failed' });
  expect(await refreshAuthenticationMetadata(async () => local)).toEqual({
    status: 'completed',
    metadata: local,
  });

  const rejected = new ApiError('Another validation failure', 400, 'invalid-request');
  const metadata: AuthenticationMetadata = { ...local, passwordConfigured: true };

  expect(
    await changeOwnerPassword(metadata, 'current', 'fixture-new-password', async () => {
      throw rejected;
    }),
  ).toEqual({ status: 'failed' });
});
