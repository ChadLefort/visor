import { PASSWORD_LENGTH, PasswordSchema } from './auth';
import type { AuthenticationMetadata } from './auth';

export const canSetOwnerPassword = (metadata: AuthenticationMetadata | null) =>
  metadata?.passwordConfigured === false &&
  metadata.localTrust === 'enabled' &&
  metadata.authSource === 'trusted-local';

export const isNewOwnerPassword = (password: string) => PasswordSchema.safeParse(password).success;

export const PASSWORD_LENGTH_PROBLEM = `Enter ${PASSWORD_LENGTH}.`;

export const newPasswordProblem = (password: string) =>
  isNewOwnerPassword(password) ? undefined : PASSWORD_LENGTH_PROBLEM;

export const PASSWORD_MISMATCH = "The passwords don't match.";

export const OWNER_PASSWORD_COPY = {
  title: 'Sign in from your phone',
  about:
    "A password lets your phone, a browser or another computer in. The Visor app on this computer doesn't need it.",
  username: 'Your username is {username}.',
} as const;

export const usernameNote = (username: string) =>
  OWNER_PASSWORD_COPY.username.replace('{username}', () => username);

// oxlint-disable-next-line visor/comments -- the sign-in page is open to anyone who can reach it
// Whoever opens the page reads this, so it names neither the owner nor their computer.
export const NO_PASSWORD_COPY = {
  title: 'Set a password first',
  about:
    "This Visor has no password yet, so nothing can sign in to it from here. On the computer it runs on, set one in the Visor app's Settings, or run visor in a terminal. Its setup asks for one, and Tools, Run setup again opens it later.",
  missing: "There's still no password.",
} as const;
