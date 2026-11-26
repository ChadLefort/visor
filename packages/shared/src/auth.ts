import * as z from 'zod/mini';

export const AuthenticationSourceSchema = z.enum(['password', 'trusted-local']);

export type AuthenticationSource = z.infer<typeof AuthenticationSourceSchema>;

export const AuthenticationMetadataSchema = z.strictObject({
  passwordConfigured: z.boolean(),
  localTrust: z.enum(['enabled', 'disabled', 'unavailable']),
  authSource: z.nullable(AuthenticationSourceSchema),
});

export type AuthenticationMetadata = z.infer<typeof AuthenticationMetadataSchema>;

export const OwnerSchema = z.object({ id: z.string(), username: z.string(), name: z.string() });

export const SessionSchema = z.object({
  authenticated: z.boolean(),
  requiresAuth: z.boolean(),
  owner: z.optional(z.nullable(OwnerSchema)),
});

export type Session = z.infer<typeof SessionSchema>;

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;
export const SESSION_COOKIE_SUFFIX = 'session_token';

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
});

export const SetPasswordSchema = z.strictObject({ password: PasswordSchema });

export const ChangePasswordSchema = z.strictObject({
  currentPassword: CurrentPasswordSchema,
  newPassword: PasswordSchema,
});

export const NoInputSchema = z.strictObject({});

export const RenameOwnerSchema = z.strictObject({
  name: z.pipe(z.string().check(z.trim()), OwnerNameSchema),
});

export const PHOTO_URL = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

export const PhotoInputSchema = z.strictObject({ photo: z.string().check(z.regex(PHOTO_URL)) });

export const RenamedOwnerSchema = z.object({ owner: OwnerSchema });
