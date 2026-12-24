import { PASSWORD_LENGTH, PasswordSchema } from './auth';
import type { AuthenticationMetadata } from './auth';

export const canSetOwnerPassword = (metadata: AuthenticationMetadata | null) =>
  metadata?.passwordConfigured === false &&
  metadata.localTrust === 'enabled' &&
  metadata.authSource === 'trusted-local';

export const isNewOwnerPassword = (password: string) => PasswordSchema.safeParse(password).success;

export const newPasswordProblem = (password: string) =>
  isNewOwnerPassword(password) ? undefined : `Enter ${PASSWORD_LENGTH}.`;

export const PASSWORD_MISMATCH = "The passwords don't match.";

export const OWNER_PASSWORD_COPY = {
  title: 'Sign in from your phone',
  about:
    'This computer signs in on its own. A password lets your phone or another computer in too.',
} as const;
