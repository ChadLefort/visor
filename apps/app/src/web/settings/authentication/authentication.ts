import {
  AuthenticationMetadataSchema,
  ChangePasswordSchema,
  PASSWORD_LENGTH,
  PasswordSchema,
} from '@visor/shared/auth/auth';
import type { AuthenticationMetadata } from '@visor/shared/auth/auth';
import { ApiError } from '@visor/ui/api';

export const AUTHENTICATION_KEY = ['authentication'] as const;

export type SetOwnerPassword = (password: string) => Promise<void>;

export type ChangeOwnerPassword = (currentPassword: string, newPassword: string) => Promise<void>;

export type RevokeLocalTrust = () => Promise<void>;

export const canSetOwnerPassword = (metadata: AuthenticationMetadata | null) =>
  metadata?.passwordConfigured === false &&
  metadata.localTrust === 'enabled' &&
  metadata.authSource === 'trusted-local';

export const canChangeOwnerPassword = (metadata: AuthenticationMetadata | null) =>
  metadata?.passwordConfigured === true && metadata.authSource !== null;

export const canRevokeLocalTrust = (metadata: AuthenticationMetadata | null) =>
  metadata?.localTrust === 'enabled' && metadata.authSource !== null;

const isNewOwnerPassword = (password: string) => PasswordSchema.safeParse(password).success;

export const newPasswordProblem = (password: string) =>
  isNewOwnerPassword(password) ? undefined : `Enter ${PASSWORD_LENGTH}.`;

export type AuthenticationActionResult = {
  status:
    | 'completed'
    | 'unavailable'
    | 'invalid-password'
    | 'confirmation-required'
    | 'failed'
    | 'incorrect-password'
    | 'rate-limited';
};

const authenticationFailure = (cause: unknown): AuthenticationActionResult => ({
  status:
    cause instanceof ApiError && cause.code === 'incorrect-password'
      ? 'incorrect-password'
      : cause instanceof ApiError && cause.status === 429
        ? 'rate-limited'
        : 'failed',
});

export const refreshAuthenticationMetadata = async (
  refresh: () => Promise<AuthenticationMetadata>,
) => {
  try {
    const metadata = AuthenticationMetadataSchema.parse(await refresh());

    return { status: 'completed', metadata } as const;
  } catch {
    return { status: 'failed' } as const;
  }
};

export const configureOwnerPassword = async (
  metadata: AuthenticationMetadata | null,
  password: string,
  setPassword?: SetOwnerPassword,
): Promise<AuthenticationActionResult> => {
  if (!canSetOwnerPassword(metadata) || !setPassword) return { status: 'unavailable' };

  if (!isNewOwnerPassword(password)) return { status: 'invalid-password' };

  try {
    await setPassword(password);

    return { status: 'completed' };
  } catch (error) {
    return authenticationFailure(error);
  }
};

export const changeOwnerPassword = async (
  metadata: AuthenticationMetadata | null,
  currentPassword: string,
  newPassword: string,
  changePassword?: ChangeOwnerPassword,
): Promise<AuthenticationActionResult> => {
  if (!canChangeOwnerPassword(metadata) || !changePassword) return { status: 'unavailable' };

  if (!ChangePasswordSchema.safeParse({ currentPassword, newPassword }).success) {
    return { status: 'invalid-password' };
  }

  try {
    await changePassword(currentPassword, newPassword);

    return { status: 'completed' };
  } catch (error) {
    return authenticationFailure(error);
  }
};

export const revokeOwnerLocalTrust = async (
  metadata: AuthenticationMetadata | null,
  confirmed: boolean,
  revokeLocalTrust?: RevokeLocalTrust,
): Promise<AuthenticationActionResult> => {
  if (!canRevokeLocalTrust(metadata) || !revokeLocalTrust) return { status: 'unavailable' };

  if (!confirmed) return { status: 'confirmation-required' };

  try {
    await revokeLocalTrust();

    return { status: 'completed' };
  } catch (error) {
    return authenticationFailure(error);
  }
};
