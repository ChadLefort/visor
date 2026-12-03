import {
  LocalOwnerNameSchema,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
} from '@visor/shared/auth/auth';
import { RequestError } from '@visor/shared/responses';

export const SESSION_LIFETIME_SECONDS = 30 * 24 * 60 * 60;
export const SHORT_SESSION_LIFETIME_SECONDS = 24 * 60 * 60;

export type LocalOwnerName = { username: string; name: string };

// OS account names can contain characters Visor usernames do not allow.
export const localUsername = (osName: string) =>
  osName
    .replaceAll(/[^a-zA-Z0-9_.]/g, '_')
    .padEnd(USERNAME_MIN_LENGTH, '_')
    .slice(0, USERNAME_MAX_LENGTH);

export const validateLocalOwnerName = (input: LocalOwnerName) => {
  const parsed = LocalOwnerNameSchema.safeParse(input);

  if (!parsed.success) {
    throw new RequestError('invalid-request', 'Provide a valid named local owner.', {
      cause: parsed.error,
    });
  }

  return parsed.data;
};
