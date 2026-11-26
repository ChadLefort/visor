import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import {
  AuthenticationMetadataSchema,
  AuthMethodsSchema,
  OidcRedirectResponseSchema,
  PasskeyListResponseSchema,
  PasskeySummarySchema,
  SessionSchema,
  type SignInResponse,
  SignInResponseSchema,
  TwoFactorBackupCodesResponseSchema,
  type TwoFactorChallenge,
  TwoFactorSetupResponseSchema,
} from '@visor/shared/auth';
import { type OidcConfigInput, OidcStatusSchema } from '@visor/shared/oidc';
import { OkSchema } from '@visor/shared/responses';
import { post, request } from '@visor/ui/api';
import * as z from 'zod/mini';

const TwoFactorDisabledSchema = z.strictObject({ disabled: z.literal(true) });
const PasskeyResultSchema = z.strictObject({ passkey: PasskeySummarySchema });
const PasskeyDeletedSchema = z.strictObject({ deleted: z.literal(true) });

const WebAuthnRegistrationOptionsSchema = z.looseObject({
  challenge: z.string(),
  rp: z.looseObject({ name: z.string() }),
  user: z.looseObject({ id: z.string(), name: z.string(), displayName: z.string() }),
  pubKeyCredParams: z.array(z.looseObject({ type: z.literal('public-key'), alg: z.number() })),
});

const WebAuthnAuthenticationOptionsSchema = z.looseObject({
  challenge: z.string(),
});

export const isTwoFactorChallenge = (value: SignInResponse): value is TwoFactorChallenge =>
  'twoFactorRedirect' in value && value.twoFactorRedirect === true;

export const getAuthMethods = () => request('/api/auth/methods', AuthMethodsSchema);

export const signIn = (username: string, password: string, rememberMe?: boolean) =>
  post('/api/auth/sign-in', SignInResponseSchema, {
    username,
    password,
    ...(rememberMe === undefined ? {} : { rememberMe }),
  });

export const signOut = () => post('/api/auth/sign-out', OkSchema);

export const getAuthenticationMetadata = () =>
  request('/api/auth/metadata', AuthenticationMetadataSchema);

export const setOwnerPassword = (password: string) =>
  post('/api/auth/password', OkSchema, { password });

export const requestPasswordChange = (currentPassword: string, newPassword: string) =>
  post('/api/auth/password/change', OkSchema, { currentPassword, newPassword });

export const revokeLocalTrust = () => post('/api/auth/local-trust/revoke', OkSchema);

export const startTwoFactorSetup = (password: string) =>
  post('/api/auth/two-factor/setup', TwoFactorSetupResponseSchema, { password });

export const verifyTwoFactorTotp = (code: string, trustDevice?: boolean) =>
  post('/api/auth/two-factor/verify-totp', SessionSchema, {
    code,
    ...(trustDevice === undefined ? {} : { trustDevice }),
  });

export const verifyTwoFactorBackupCode = (code: string, trustDevice?: boolean) =>
  post('/api/auth/two-factor/verify-backup-code', SessionSchema, {
    code,
    ...(trustDevice === undefined ? {} : { trustDevice }),
  });

export const disableTwoFactor = (password: string) =>
  post('/api/auth/two-factor/disable', TwoFactorDisabledSchema, { password });

export const regenerateBackupCodes = (password: string) =>
  post('/api/auth/two-factor/backup-codes', TwoFactorBackupCodesResponseSchema, { password });

const browserOrigin = () =>
  typeof window === 'undefined' || !window.location?.origin || window.location.origin === 'null'
    ? undefined
    : window.location.origin;

export const listPasskeys = () => request('/api/auth/passkey/list', PasskeyListResponseSchema);

export const startPasskeyRegistration = async (
  name?: string,
): Promise<PublicKeyCredentialCreationOptionsJSON> => {
  const origin = browserOrigin();

  return (await post('/api/auth/passkey/register/options', WebAuthnRegistrationOptionsSchema, {
    ...(name ? { name } : {}),
    ...(origin ? { origin } : {}),
  })) as PublicKeyCredentialCreationOptionsJSON;
};

export const verifyPasskeyRegistration = (response: unknown, name?: string) => {
  const origin = browserOrigin();

  return post('/api/auth/passkey/register/verify', PasskeyResultSchema, {
    ...(name ? { name } : {}),
    ...(origin ? { origin } : {}),
    response,
  });
};

export const renamePasskey = (id: string, name: string) =>
  request(`/api/auth/passkey/${encodeURIComponent(id)}`, PasskeyResultSchema, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  });

export const deletePasskey = (id: string) =>
  request(`/api/auth/passkey/${encodeURIComponent(id)}`, PasskeyDeletedSchema, {
    method: 'DELETE',
  });

export const startPasskeyAuthentication =
  async (): Promise<PublicKeyCredentialRequestOptionsJSON> => {
    const origin = browserOrigin();

    return (await post(
      '/api/auth/passkey/authenticate/options',
      WebAuthnAuthenticationOptionsSchema,
      origin ? { origin } : {},
    )) as PublicKeyCredentialRequestOptionsJSON;
  };

export const verifyPasskeyAuthentication = (response: unknown, rememberMe?: boolean) => {
  const origin = browserOrigin();

  return post('/api/auth/passkey/authenticate/verify', SessionSchema, {
    response,
    ...(origin ? { origin } : {}),
    ...(rememberMe === undefined ? {} : { rememberMe }),
  });
};

export const saveOidcConfig = (config: OidcConfigInput) =>
  request('/api/auth/oidc', OidcStatusSchema, {
    method: 'PUT',
    body: JSON.stringify(config),
  });

export const deleteOidcConfig = () =>
  request('/api/auth/oidc', OidcStatusSchema, { method: 'DELETE' });

export const startOidcLink = () =>
  post('/api/auth/oidc/link/start', OidcRedirectResponseSchema, {});

export const unlinkOidc = () => post('/api/auth/oidc/unlink', OidcStatusSchema, {});

export const startOidcSignIn = (options?: { rememberMe?: boolean; returnPath?: string }) =>
  post('/api/auth/oidc/start', OidcRedirectResponseSchema, options ?? {});
