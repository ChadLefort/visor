import * as z from 'zod/mini';

import { LOCAL_LAUNCH_PATH } from './backend-sign-in';
import { MobileLoopbackCallbackSchema } from './mobile-callback';
import { OidcConfigInputSchema, OidcPublicMethodSchema, OidcStatusSchema } from './oidc';

export const AuthenticationSourceSchema = z.enum(['password', 'passkey', 'oidc', 'trusted-local']);

export type AuthenticationSource = z.infer<typeof AuthenticationSourceSchema>;

export const AuthenticationMetadataSchema = z.strictObject({
  passwordConfigured: z.boolean(),
  localTrust: z.enum(['enabled', 'disabled', 'unavailable']),
  authSource: z.nullable(AuthenticationSourceSchema),
  twoFactorEnabled: z.optional(z.boolean()),
  passkeyCount: z.optional(z.number()),
  passkeysAvailable: z.optional(z.boolean()),
  passkeyOrigins: z.optional(z.array(z.string())),
  publicOrigin: z.optional(z.string()),
  oidc: z.optional(OidcStatusSchema),
});

export type AuthenticationMetadata = z.infer<typeof AuthenticationMetadataSchema>;

// oxlint-disable-next-line visor/comments
/**
 * The sign-in buttons to show. A page names its own origin: a passkey works only on the origin it
 * was made for, and the identity provider only sends a browser back to one origin. The iPhone app
 * names none, since its SSO and passkey flows move its sign-in browser to the origin they need.
 */
export const AuthMethodsSchema = z.strictObject({
  password: z.boolean(),
  passkey: z.boolean(),
  oidc: z.nullable(OidcPublicMethodSchema),
});

export type AuthMethods = z.infer<typeof AuthMethodsSchema>;

export const OwnerSchema = z.object({ id: z.string(), username: z.string(), name: z.string() });

/**
 * The API this server speaks to the iPhone app, which a server sends with its session. Raise it
 * when the app comes to need something an older server doesn't send: an app built against a level
 * asks the owner to update a server below it, rather than failing to read what that server says.
 */
export const SERVER_API_LEVEL = 6;

export const SessionSchema = z.object({
  authenticated: z.boolean(),
  requiresAuth: z.boolean(),
  owner: z.optional(z.nullable(OwnerSchema)),
  photoVersion: z.optional(z.string()),
  api: z.optional(z.number()),
});

export type Session = z.infer<typeof SessionSchema>;

export const TWO_FACTOR_METHODS = ['totp', 'backup-code'] as const;

export type TwoFactorMethod = (typeof TWO_FACTOR_METHODS)[number];

export const TwoFactorChallengeSchema = z.strictObject({
  twoFactorRedirect: z.literal(true),
  twoFactorMethods: z.array(z.enum(TWO_FACTOR_METHODS)),
});

export type TwoFactorChallenge = z.infer<typeof TwoFactorChallengeSchema>;

export const SignInResponseSchema = z.union([SessionSchema, TwoFactorChallengeSchema]);

export type SignInResponse = z.infer<typeof SignInResponseSchema>;

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 30;
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;
export const PASSKEY_NAME_MAX_LENGTH = 80;
export const TOTP_CODE_LENGTH = 6;
export const BACKUP_CODE_MIN_LENGTH = 6;
export const BACKUP_CODE_MAX_LENGTH = 64;
export const TRUST_DEVICE_DAYS = 30;
const PKCE_CHALLENGE_MIN_LENGTH = 43;
const PKCE_CHALLENGE_MAX_LENGTH = 128;
const PKCE_VERIFIER_MIN_LENGTH = 43;
const PKCE_VERIFIER_MAX_LENGTH = 128;
export const SESSION_COOKIE_SUFFIX = 'session_token';
export const TRUST_DEVICE_COOKIE_SUFFIX = 'trust_device';
export const TWO_FACTOR_COOKIE_SUFFIX = 'two_factor';
export const APP_URL_SCHEME = 'visor';

export const MOBILE_SIGN_IN_ERROR_CODES = {
  oidcUnavailable: 'oidc_unavailable',
  passkeyUnavailable: 'passkey_unavailable',
  providerUnavailable: 'provider_unavailable',
  invalidRequest: 'invalid_request',
  unauthorized: 'unauthorized',
  accessDenied: 'access_denied',
} as const;

export const OIDC_CALLBACK_PATH = '/api/auth/oidc/callback';

export const OIDC_RETURN_PARAM = 'oidc';

export const OIDC_RETURN = ['linked', 'error'] as const;

type OidcReturn = (typeof OIDC_RETURN)[number];

const OIDC_RETURN_PATHS = { link: '/settings/account', signIn: '/' } as const;

export const oidcReturnUrl = (
  origin: string,
  flow: keyof typeof OIDC_RETURN_PATHS,
  state: OidcReturn,
) => `${origin}${OIDC_RETURN_PATHS[flow]}?${OIDC_RETURN_PARAM}=${state}`;

export const AUTH_ENDPOINTS = {
  authMethods: '/api/auth/methods',
  metadata: '/api/auth/metadata',
  signIn: '/api/auth/sign-in',
  signOut: '/api/auth/sign-out',
  password: '/api/auth/password',
  passwordChange: '/api/auth/password/change',
  localTrustRevoke: '/api/auth/local-trust/revoke',
  twoFactorSetup: '/api/auth/two-factor/setup',
  twoFactorVerifyTotp: '/api/auth/two-factor/verify-totp',
  twoFactorVerifyBackup: '/api/auth/two-factor/verify-backup-code',
  twoFactorDisable: '/api/auth/two-factor/disable',
  twoFactorBackupCodes: '/api/auth/two-factor/backup-codes',
  passkey: '/api/auth/passkey',
  passkeyList: '/api/auth/passkey/list',
  passkeyRegisterOptions: '/api/auth/passkey/register/options',
  passkeyRegisterVerify: '/api/auth/passkey/register/verify',
  passkeyAuthenticateOptions: '/api/auth/passkey/authenticate/options',
  passkeyAuthenticateVerify: '/api/auth/passkey/authenticate/verify',
  passkeyMobileStart: '/api/auth/passkey/mobile/start',
  passkeyMobileVerify: '/api/auth/passkey/mobile/verify',
  oidc: '/api/auth/oidc',
  oidcStart: '/api/auth/oidc/start',
  oidcLinkStart: '/api/auth/oidc/link/start',
  oidcUnlink: '/api/auth/oidc/unlink',
  oidcMobileStart: '/api/auth/oidc/mobile/start',
  oidcMobileApprove: '/api/auth/oidc/mobile/approve',
  mobileRedeem: '/api/auth/mobile/redeem',
  profile: '/api/profile',
  profilePhoto: '/api/profile/photo',
  session: '/api/session',
  localLaunch: LOCAL_LAUNCH_PATH,
} as const;

const IPV4_LITERAL = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/** WebAuthn rejects IP address RP IDs; passkeys require `localhost` or a DNS hostname. */
export const isPasskeyOriginSupported = (origin: string): boolean => {
  try {
    const { hostname } = new URL(origin);

    if (!hostname) return false;

    // WHATWG URL wraps IPv6 literals in brackets and normalizes IPv4 literals to dotted quads.
    if (hostname.startsWith('[') || hostname.includes(':')) return false;

    return !IPV4_LITERAL.test(hostname);
  } catch {
    return false;
  }
};

export const PASSWORD_CHANGE_NOTE =
  'Signs out your other sessions. Passkeys and single sign-on stay.';

export const PASSWORD_LENGTH = `${PASSWORD_MIN_LENGTH} to ${PASSWORD_MAX_LENGTH} characters`;

export const PasswordSchema = z
  .string()
  .check(z.minLength(PASSWORD_MIN_LENGTH), z.maxLength(PASSWORD_MAX_LENGTH));

export const CurrentPasswordSchema = z
  .string()
  .check(z.minLength(1), z.maxLength(PASSWORD_MAX_LENGTH));

export const UsernameSchema = z
  .string()
  .check(z.regex(new RegExp(`^[a-zA-Z0-9_.]{${USERNAME_MIN_LENGTH},${USERNAME_MAX_LENGTH}}$`)));

export const OWNER_NAME_MAX = 100;

export const OwnerNameSchema = z.string().check(
  z.minLength(1),
  z.maxLength(OWNER_NAME_MAX),
  z.refine((name) => name.trim() === name && !/\p{Cc}/u.test(name)),
);

export const LocalOwnerNameSchema = z.strictObject({
  username: UsernameSchema,
  name: OwnerNameSchema,
});

export const SignInSchema = z.strictObject({
  username: UsernameSchema,
  password: CurrentPasswordSchema,
  rememberMe: z.optional(z.boolean()),
});

export const SetPasswordSchema = z.strictObject({ password: PasswordSchema });

export const ChangePasswordSchema = z.strictObject({
  currentPassword: CurrentPasswordSchema,
  newPassword: PasswordSchema,
});

export const TwoFactorPasswordSchema = z.strictObject({
  password: CurrentPasswordSchema,
});

export const TwoFactorSetupResponseSchema = z.strictObject({
  totpURI: z.string(),
  qrSvg: z.string(),
  backupCodes: z.array(z.string()),
});

export type TwoFactorSetupResponse = z.infer<typeof TwoFactorSetupResponseSchema>;

export const TwoFactorVerifyTotpSchema = z.strictObject({
  code: z.string().check(z.trim(), z.regex(new RegExp(`^\\d{${TOTP_CODE_LENGTH}}$`))),
  trustDevice: z.optional(z.boolean()),
});

export const TwoFactorVerifyBackupSchema = z.strictObject({
  code: z
    .string()
    .check(z.trim(), z.minLength(BACKUP_CODE_MIN_LENGTH), z.maxLength(BACKUP_CODE_MAX_LENGTH)),
  trustDevice: z.optional(z.boolean()),
});

export const TwoFactorBackupCodesResponseSchema = z.strictObject({
  backupCodes: z.array(z.string()),
});

export const TwoFactorDisabledSchema = z.strictObject({ disabled: z.literal(true) });

export const PasskeySummarySchema = z.strictObject({
  id: z.string(),
  name: z.nullable(z.string()),
  deviceType: z.string(),
  backedUp: z.boolean(),
  createdAt: z.nullable(z.number()),
});

export type PasskeySummary = z.infer<typeof PasskeySummarySchema>;

export const PasskeyListResponseSchema = z.strictObject({
  passkeys: z.array(PasskeySummarySchema),
});

export const PasskeyResultSchema = z.strictObject({ passkey: PasskeySummarySchema });

export const PasskeyDeletedSchema = z.strictObject({ deleted: z.literal(true) });

const PasskeyNameSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(PASSKEY_NAME_MAX_LENGTH));

const PasskeyOriginSchema = z.string().check(z.maxLength(256));

export const PasskeyRenameSchema = z.strictObject({
  name: PasskeyNameSchema,
});

export const PasskeyStartRegisterSchema = z.strictObject({
  name: z.optional(PasskeyNameSchema),
  origin: z.optional(PasskeyOriginSchema),
  password: CurrentPasswordSchema,
});

export const PasskeyVerifyRegisterSchema = z.strictObject({
  response: z.record(z.string(), z.unknown()),
  name: z.optional(PasskeyNameSchema),
  origin: z.optional(PasskeyOriginSchema),
});

export const PasskeyStartAuthenticateSchema = z.strictObject({
  origin: z.optional(PasskeyOriginSchema),
});

export const PasskeyVerifyAuthenticateSchema = z.strictObject({
  response: z.record(z.string(), z.unknown()),
  rememberMe: z.optional(z.boolean()),
  origin: z.optional(PasskeyOriginSchema),
});

export const OidcLinkStartSchema = z.strictObject({ password: CurrentPasswordSchema });

export const OidcSaveSchema = z.extend(OidcConfigInputSchema, { password: CurrentPasswordSchema });

export const OidcStartSchema = z.strictObject({
  rememberMe: z.optional(z.boolean()),
  returnPath: z.optional(z.string().check(z.maxLength(512))),
});

export const RedirectResponseSchema = z.strictObject({
  url: z.string(),
});

export const PkceCodeChallengeSchema = z
  .string()
  .check(
    z.regex(
      new RegExp(`^[A-Za-z0-9_-]{${PKCE_CHALLENGE_MIN_LENGTH},${PKCE_CHALLENGE_MAX_LENGTH}}$`),
    ),
  );

export const PkceCodeVerifierSchema = z
  .string()
  .check(
    z.regex(
      new RegExp(`^[A-Za-z0-9._~-]{${PKCE_VERIFIER_MIN_LENGTH},${PKCE_VERIFIER_MAX_LENGTH}}$`),
    ),
  );

// oxlint-disable-next-line visor/comments -- RFC 8252 8.6: any local program can listen on a loopback port
/**
 * The page on Visor's own origin where the owner signs an app in. A loopback callback could be any
 * local program listening on a port, so the owner approves it here first (RFC 8252 section 8.6).
 */
export const MOBILE_SIGN_IN_PAGE = '/sign-in/phone';

export const MobileSignInMethodSchema = z.enum(['passkey', 'oidc']);

export type MobileSignInMethod = z.infer<typeof MobileSignInMethodSchema>;

export const PasskeyVerifyMobileSchema = z.strictObject({
  response: z.record(z.string(), z.unknown()),
  origin: z.optional(PasskeyOriginSchema),
  codeChallenge: PkceCodeChallengeSchema,
  callback: z.optional(MobileLoopbackCallbackSchema),
});

export const OidcMobileApproveSchema = z.strictObject({
  codeChallenge: PkceCodeChallengeSchema,
  callback: MobileLoopbackCallbackSchema,
});

export const MobileRedeemSchema = z.strictObject({
  claim: z.string().check(z.minLength(16), z.maxLength(256)),
  codeVerifier: PkceCodeVerifierSchema,
});

export const NoInputSchema = z.strictObject({});

export const RenameOwnerSchema = z.strictObject({
  name: z.pipe(z.string().check(z.trim()), OwnerNameSchema),
});

export const PHOTO_URL = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

export const PhotoSavedSchema = z.object({ photoVersion: z.string() });

export const PhotoInputSchema = z.strictObject({ photo: z.string().check(z.regex(PHOTO_URL)) });

export const RenamedOwnerSchema = z.object({ owner: OwnerSchema });
