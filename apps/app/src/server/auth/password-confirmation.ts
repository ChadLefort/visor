import { json } from '~/lib/http/response.server';
import type { RateLimit } from '~/server/runtime/rate-limit';

import { passwordAttempt, tooManyAttempts } from './attempts';
import type { ProfileAuthentication } from './service';

export const confirmPassword = async (
  auth: Pick<ProfileAuthentication, 'checkPassword'>,
  attempts: RateLimit,
  address: string,
  password: string,
  signal?: AbortSignal,
) => {
  const key = passwordAttempt(address);

  if (!attempts.take(key)) return tooManyAttempts();

  const outcome = await auth.checkPassword(password, signal);

  if (outcome === 'unset') {
    return json(409, { error: 'Set an owner password before adding another way to sign in.' });
  }

  if (outcome === 'incorrect') {
    return json(401, { code: 'incorrect-password', error: 'Password is incorrect.' });
  }

  attempts.forget(key);

  return undefined;
};
