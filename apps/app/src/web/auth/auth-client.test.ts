import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import {
  deleteOidcConfig,
  deletePasskey,
  disableTwoFactor,
  getAuthMethods,
  isTwoFactorChallenge,
  listPasskeys,
  regenerateBackupCodes,
  renamePasskey,
  saveOidcConfig,
  signIn,
  signOut,
  startOidcLink,
  startOidcSignIn,
  startPasskeyAuthentication,
  startPasskeyRegistration,
  startTwoFactorSetup,
  unlinkOidc,
  verifyPasskeyAuthentication,
  verifyPasskeyRegistration,
  verifyTwoFactorBackupCode,
  verifyTwoFactorTotp,
} from './auth-client';

afterEach(() => {
  mock.restore();
});

const SESSION = {
  authenticated: true,
  requiresAuth: true,
  owner: { id: 'fixture-owner', username: 'fixture.owner', name: 'Fixture Owner' },
};

const OIDC_STATUS = {
  configured: true,
  enabled: false,
  linked: false,
  preset: 'authentik' as const,
  displayName: 'Authentik',
  issuerUrl: 'https://auth.example.com/application/o/visor/',
  clientId: 'visor-client',
  hasClientSecret: true,
  scopes: ['openid', 'profile', 'email'],
  boundEmail: null,
  boundSubject: null,
  boundAt: null,
};

it('signs in through /api/auth/sign-in with rememberMe and handles both sessions and 2FA challenges', async () => {
  const fetch = spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json(SESSION))
    .mockResolvedValueOnce(
      Response.json({ twoFactorRedirect: true, twoFactorMethods: ['totp', 'backup-code'] }),
    );

  const signedIn = await signIn('fixture.owner', 'fixture-only-password', true);

  expect(isTwoFactorChallenge(signedIn)).toBe(false);
  expect(signedIn).toMatchObject({ owner: { id: 'fixture-owner' } });
  expect(fetch).toHaveBeenNthCalledWith(
    1,
    '/api/auth/sign-in',
    expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      body: JSON.stringify({
        username: 'fixture.owner',
        password: 'fixture-only-password',
        rememberMe: true,
      }),
    }),
  );

  const challenge = await signIn('fixture.owner', 'fixture-only-password', false);

  expect(isTwoFactorChallenge(challenge)).toBe(true);
  expect(challenge).toEqual({
    twoFactorRedirect: true,
    twoFactorMethods: ['totp', 'backup-code'],
  });
});

it('surfaces a generic login failure and uses only the normalized sign-out endpoint', async () => {
  const fetch = spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({ error: 'Invalid username or password.' }, { status: 401 }),
  );

  await expect(signIn('fixture.owner', 'fixture-only-wrong-password')).rejects.toThrow(
    'Invalid username or password',
  );
  fetch.mockResolvedValue(Response.json({ ok: true }));
  await signOut();
  expect(fetch).toHaveBeenCalledWith(
    '/api/auth/sign-out',
    expect.objectContaining({ method: 'POST', credentials: 'same-origin' }),
  );
});

it('reads auth methods and validates two-factor endpoints', async () => {
  const fetch = spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(
      Response.json({
        password: true,
        passkey: true,
        oidc: { preset: 'authentik', displayName: 'Authentik', color: '#fd4b2d', ink: '#ffffff' },
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        totpURI: 'otpauth://totp/Visor:owner?secret=JBSWY3DPEHPK3PXP',
        qrSvg: '<svg></svg>',
        backupCodes: ['AAAA-BBBB', 'CCCC-DDDD'],
      }),
    )
    .mockResolvedValueOnce(Response.json(SESSION))
    .mockResolvedValueOnce(Response.json(SESSION))
    .mockResolvedValueOnce(Response.json({ backupCodes: ['EEEE-FFFF'] }))
    .mockResolvedValueOnce(Response.json({ disabled: true }));

  expect(await getAuthMethods()).toMatchObject({ passkey: true, oidc: { preset: 'authentik' } });
  expect(await startTwoFactorSetup('current-secret')).toMatchObject({
    backupCodes: ['AAAA-BBBB', 'CCCC-DDDD'],
  });
  expect(await verifyTwoFactorTotp('123456', true)).toMatchObject({ authenticated: true });
  expect(await verifyTwoFactorBackupCode('AAAA-BBBB', false)).toMatchObject({
    authenticated: true,
  });
  expect(await regenerateBackupCodes('current-secret')).toEqual({ backupCodes: ['EEEE-FFFF'] });
  expect(await disableTwoFactor('current-secret')).toEqual({ disabled: true });

  expect(fetch).toHaveBeenNthCalledWith(
    3,
    '/api/auth/two-factor/verify-totp',
    expect.objectContaining({ body: JSON.stringify({ code: '123456', trustDevice: true }) }),
  );
});

it('calls passkey and OIDC endpoints with validated payloads', async () => {
  const passkey = {
    id: 'pk-1',
    name: 'MacBook Touch ID',
    deviceType: 'multiDevice',
    backedUp: true,
    createdAt: 1_700_000_000_000,
  };

  const fetch = spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ passkeys: [passkey] }))
    .mockResolvedValueOnce(Response.json({ challenge: 'abc' }))
    .mockResolvedValueOnce(Response.json({ passkey }))
    .mockResolvedValueOnce(Response.json({ passkey: { ...passkey, name: 'Work Mac' } }))
    .mockResolvedValueOnce(Response.json({ deleted: true }))
    .mockResolvedValueOnce(Response.json({ challenge: 'def' }))
    .mockResolvedValueOnce(Response.json(SESSION))
    .mockResolvedValueOnce(Response.json(OIDC_STATUS))
    .mockResolvedValueOnce(Response.json({ url: 'https://auth.example.com/authorize?state=1' }))
    .mockResolvedValueOnce(Response.json(OIDC_STATUS))
    .mockResolvedValueOnce(Response.json(OIDC_STATUS))
    .mockResolvedValueOnce(Response.json({ url: 'https://auth.example.com/authorize?state=2' }));

  expect(await listPasskeys()).toEqual({ passkeys: [passkey] });
  expect(await startPasskeyRegistration('MacBook Touch ID')).toEqual({ challenge: 'abc' });
  expect(await verifyPasskeyRegistration({ id: 'pk-1' }, 'MacBook Touch ID')).toEqual({ passkey });
  expect(await renamePasskey('pk-1', 'Work Mac')).toMatchObject({ passkey: { name: 'Work Mac' } });
  expect(await deletePasskey('pk-1')).toEqual({ deleted: true });
  expect(await startPasskeyAuthentication()).toEqual({ challenge: 'def' });
  expect(await verifyPasskeyAuthentication({ id: 'pk-1' }, true)).toMatchObject({
    authenticated: true,
  });

  expect(
    await saveOidcConfig({
      preset: 'authentik',
      displayName: 'Authentik',
      issuerUrl: 'https://auth.example.com/application/o/visor/',
      clientId: 'visor-client',
    }),
  ).toEqual(OIDC_STATUS);
  expect(await startOidcLink()).toEqual({ url: 'https://auth.example.com/authorize?state=1' });
  expect(await unlinkOidc()).toEqual(OIDC_STATUS);
  expect(await deleteOidcConfig()).toEqual(OIDC_STATUS);
  expect(await startOidcSignIn({ rememberMe: true, returnPath: '/frame' })).toEqual({
    url: 'https://auth.example.com/authorize?state=2',
  });

  expect(fetch).toHaveBeenNthCalledWith(
    4,
    '/api/auth/passkey/pk-1',
    expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ name: 'Work Mac' }) }),
  );
  expect(fetch).toHaveBeenNthCalledWith(
    5,
    '/api/auth/passkey/pk-1',
    expect.objectContaining({ method: 'DELETE' }),
  );
  expect(fetch).toHaveBeenNthCalledWith(
    8,
    '/api/auth/oidc',
    expect.objectContaining({ method: 'PUT' }),
  );
});
