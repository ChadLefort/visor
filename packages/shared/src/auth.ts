import * as z from 'zod/mini';

import { OidcPublicMethodSchema, OidcStatusSchema } from './oidc';

export const AuthenticationSourceSchema = z.enum(['password', 'passkey', 'oidc', 'trusted-local']);

export type AuthenticationSource = z.infer<typeof AuthenticationSourceSchema>;

export const AuthenticationMetadataSchema = z.strictObject({
  passwordConfigured: z.boolean(),
  localTrust: z.enum(['enabled', 'disabled', 'unavailable']),
  authSource: z.nullable(AuthenticationSourceSchema),
  twoFactorEnabled: z.optional(z.boolean()),
  passkeyCount: z.optional(z.number()),
  oidc: z.optional(OidcStatusSchema),
});

export type AuthenticationMetadata = z.infer<typeof AuthenticationMetadataSchema>;

export const AuthMethodsSchema = z.strictObject({
  password: z.boolean(),
  passkey: z.boolean(),
  oidc: z.nullable(OidcPublicMethodSchema),
});

export type AuthMethods = z.infer<typeof AuthMethodsSchema>;

export const OwnerSchema = z.object({ id: z.string(), username: z.string(), name: z.string() });

export const SessionSchema = z.object({
  authenticated: z.boolean(),
  requiresAuth: z.boolean(),
  owner: z.optional(z.nullable(OwnerSchema)),
});

export type Session = z.infer<typeof SessionSchema>;

export const TwoFactorChallengeSchema = z.strictObject({
  twoFactorRedirect: z.literal(true),
  twoFactorMethods: z.array(z.enum(['totp', 'backup-code'])),
});

export type TwoFactorChallenge = z.infer<typeof TwoFactorChallengeSchema>;

export const SignInResponseSchema = z.union([SessionSchema, TwoFactorChallengeSchema]);

export type SignInResponse = z.infer<typeof SignInResponseSchema>;

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;
export const SESSION_COOKIE_SUFFIX = 'session_token';
export const TRUST_DEVICE_COOKIE_SUFFIX = 'trust_device';
export const TWO_FACTOR_COOKIE_SUFFIX = 'two_factor';

/** How every password message states the rule. */
export const PASSWORD_LENGTH = `${PASSWORD_MIN_LENGTH} to ${PASSWORD_MAX_LENGTH} characters`;

export const PasswordSchema = z
  .string()
  .check(z.minLength(PASSWORD_MIN_LENGTH), z.maxLength(PASSWORD_MAX_LENGTH));

export const CurrentPasswordSchema = z
  .string()
  .check(z.minLength(1), z.maxLength(PASSWORD_MAX_LENGTH));

export const UsernameSchema = z.string().check(z.regex(/^[a-zA-Z0-9_.]{3,30}$/));

export const OwnerNameSchema = z.string().check(
  z.minLength(1),
  z.maxLength(100),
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
  code: z.string().check(z.trim(), z.regex(/^\d{6}$/)),
  trustDevice: z.optional(z.boolean()),
});

export const TwoFactorVerifyBackupSchema = z.strictObject({
  code: z.string().check(z.trim(), z.minLength(6), z.maxLength(64)),
  trustDevice: z.optional(z.boolean()),
});

export const TwoFactorBackupCodesResponseSchema = z.strictObject({
  backupCodes: z.array(z.string()),
});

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

export const PasskeyRenameSchema = z.strictObject({
  name: z.string().check(z.trim(), z.minLength(1), z.maxLength(80)),
});

export const PasskeyStartRegisterSchema = z.strictObject({
  name: z.optional(z.string().check(z.trim(), z.minLength(1), z.maxLength(80))),
});

export const OidcStartSchema = z.strictObject({
  rememberMe: z.optional(z.boolean()),
  returnPath: z.optional(z.string().check(z.maxLength(512))),
});

export const OidcRedirectResponseSchema = z.strictObject({
  url: z.string(),
});

export const MobileRedeemSchema = z.strictObject({
  claim: z.string().check(z.minLength(16), z.maxLength(256)),
});

export const NoInputSchema = z.strictObject({});

export const RenameOwnerSchema = z.strictObject({
  name: z.pipe(z.string().check(z.trim()), OwnerNameSchema),
});

export const PHOTO_URL = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

export const PhotoInputSchema = z.strictObject({ photo: z.string().check(z.regex(PHOTO_URL)) });

export const RenamedOwnerSchema = z.object({ owner: OwnerSchema });
