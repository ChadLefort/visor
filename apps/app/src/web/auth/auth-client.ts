import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import {
  AUTH_ENDPOINTS,
  AuthenticationMetadataSchema,
  AuthMethodsSchema,
  PasskeyDeletedSchema,
  PasskeyListResponseSchema,
  PasskeyResultSchema,
  RedirectResponseSchema,
  SessionSchema,
  SignInResponseSchema,
  TwoFactorBackupCodesResponseSchema,
  TwoFactorDisabledSchema,
  TwoFactorSetupResponseSchema,
} from '@visor/shared/auth/auth';
import type { SignInResponse, TwoFactorChallenge } from '@visor/shared/auth/auth';
import { OidcStatusSchema } from '@visor/shared/auth/oidc';
import type { OidcConfigInput } from '@visor/shared/auth/oidc';
import { OkSchema } from '@visor/shared/responses';
import { post, request } from '@visor/ui/api';
import * as z from 'zod/mini';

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
  'twoFactorRedirect' in value && value.twoFactorRedirect;

export const browserOrigin = () =>
  typeof window === 'undefined' || !window.location?.origin || window.location.origin === 'null'
    ? undefined
    : window.location.origin;

export const getAuthMethods = () => {
  const origin = browserOrigin();

  return request(
    origin
      ? `${AUTH_ENDPOINTS.authMethods}?${new URLSearchParams({ origin })}`
      : AUTH_ENDPOINTS.authMethods,
    AuthMethodsSchema,
  );
};

export const signIn = (username: string, password: string, rememberMe?: boolean) =>
  post(AUTH_ENDPOINTS.signIn, SignInResponseSchema, {
    username,
    password,
    ...(rememberMe === undefined ? {} : { rememberMe }),
  });

export const signOut = () => post(AUTH_ENDPOINTS.signOut, OkSchema);

export const getAuthenticationMetadata = () =>
  request(AUTH_ENDPOINTS.metadata, AuthenticationMetadataSchema);

export const setOwnerPassword = (password: string) =>
  post(AUTH_ENDPOINTS.password, OkSchema, { password });

export const requestPasswordChange = (currentPassword: string, newPassword: string) =>
  post(AUTH_ENDPOINTS.passwordChange, OkSchema, { currentPassword, newPassword });

export const revokeLocalTrust = () => post(AUTH_ENDPOINTS.localTrustRevoke, OkSchema);

export const startTwoFactorSetup = (password: string) =>
  post(AUTH_ENDPOINTS.twoFactorSetup, TwoFactorSetupResponseSchema, { password });

export const verifyTwoFactorTotp = (code: string, trustDevice?: boolean) =>
  post(AUTH_ENDPOINTS.twoFactorVerifyTotp, SessionSchema, {
    code,
    ...(trustDevice === undefined ? {} : { trustDevice }),
  });

export const verifyTwoFactorBackupCode = (code: string, trustDevice?: boolean) =>
  post(AUTH_ENDPOINTS.twoFactorVerifyBackup, SessionSchema, {
    code,
    ...(trustDevice === undefined ? {} : { trustDevice }),
  });

export const disableTwoFactor = (password: string) =>
  post(AUTH_ENDPOINTS.twoFactorDisable, TwoFactorDisabledSchema, { password });

export const regenerateBackupCodes = (password: string) =>
  post(AUTH_ENDPOINTS.twoFactorBackupCodes, TwoFactorBackupCodesResponseSchema, { password });

export const listPasskeys = () => request(AUTH_ENDPOINTS.passkeyList, PasskeyListResponseSchema);

export const startPasskeyRegistration = async (
  password: string,
  name?: string,
): Promise<PublicKeyCredentialCreationOptionsJSON> => {
  const origin = browserOrigin();

  return await post(AUTH_ENDPOINTS.passkeyRegisterOptions, WebAuthnRegistrationOptionsSchema, {
    password,
    ...(name ? { name } : {}),
    ...(origin ? { origin } : {}),
  });
};

export const verifyPasskeyRegistration = (response: unknown, name?: string) => {
  const origin = browserOrigin();

  return post(AUTH_ENDPOINTS.passkeyRegisterVerify, PasskeyResultSchema, {
    ...(name ? { name } : {}),
    ...(origin ? { origin } : {}),
    response,
  });
};

export const renamePasskey = (id: string, name: string) =>
  request(`${AUTH_ENDPOINTS.passkey}/${encodeURIComponent(id)}`, PasskeyResultSchema, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  });

export const deletePasskey = (id: string) =>
  request(`${AUTH_ENDPOINTS.passkey}/${encodeURIComponent(id)}`, PasskeyDeletedSchema, {
    method: 'DELETE',
  });

export const startPasskeyAuthentication =
  async (): Promise<PublicKeyCredentialRequestOptionsJSON> => {
    const origin = browserOrigin();

    return await post(
      AUTH_ENDPOINTS.passkeyAuthenticateOptions,
      WebAuthnAuthenticationOptionsSchema,
      origin ? { origin } : {},
    );
  };

export const verifyPasskeyAuthentication = (response: unknown, rememberMe?: boolean) => {
  const origin = browserOrigin();

  return post(AUTH_ENDPOINTS.passkeyAuthenticateVerify, SessionSchema, {
    response,
    ...(origin ? { origin } : {}),
    ...(rememberMe === undefined ? {} : { rememberMe }),
  });
};

export const verifyPhonePasskey = (response: unknown, codeChallenge: string, callback?: string) => {
  const origin = browserOrigin();

  return post(AUTH_ENDPOINTS.passkeyMobileVerify, RedirectResponseSchema, {
    response,
    codeChallenge,
    ...(callback ? { callback } : {}),
    ...(origin ? { origin } : {}),
  });
};

export const saveOidcConfig = (config: OidcConfigInput, password: string) =>
  request(AUTH_ENDPOINTS.oidc, OidcStatusSchema, {
    method: 'PUT',
    body: JSON.stringify({ ...config, password }),
  });

export const deleteOidcConfig = () =>
  request(AUTH_ENDPOINTS.oidc, OidcStatusSchema, { method: 'DELETE' });

export const startOidcLink = (password: string) =>
  post(AUTH_ENDPOINTS.oidcLinkStart, RedirectResponseSchema, { password });

export const unlinkOidc = () => post(AUTH_ENDPOINTS.oidcUnlink, OidcStatusSchema, {});

export const startOidcSignIn = (options?: { rememberMe?: boolean; returnPath?: string }) =>
  post(AUTH_ENDPOINTS.oidcStart, RedirectResponseSchema, options ?? {});

export const approveMobileSso = (codeChallenge: string, callback: string) =>
  post(AUTH_ENDPOINTS.oidcMobileApprove, RedirectResponseSchema, { codeChallenge, callback });
