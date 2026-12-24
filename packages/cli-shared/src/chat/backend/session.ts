import { readDurableCli } from '@visor/cli-shared/cli/durable-cli';
import { BackendSignInSchema, LOCAL_LAUNCH_PATH } from '@visor/shared/auth/backend-sign-in';
import type { BackendSignIn } from '@visor/shared/auth/backend-sign-in';
import { ExecaError } from 'execa';

export type SignIn = () => Promise<BackendSignIn>;

export type Session = { origin: string; cookie: string };

// oxlint-disable-next-line visor/comments -- what visor printed before it had this command
// An older Visor answers a command it doesn't have with the ones it does.
const UNKNOWN_COMMAND = 'Expected start,';

export const durableError = (error: unknown) => {
  if (!(error instanceof ExecaError)) return error;

  const said = String(error.stderr).trim();

  if (said.includes(UNKNOWN_COMMAND)) {
    return new Error('This Visor app is too old for visor chat. Update it, then try again.');
  }

  return new Error(said.split('\n').at(-1) || 'Visor is not answering.');
};

export const durableSignIn: SignIn = async () => {
  try {
    return BackendSignInSchema.parse(JSON.parse(await readDurableCli(['session'])));
  } catch (error) {
    throw durableError(error);
  }
};

export const openSession = async (signIn: SignIn): Promise<Session> => {
  const { origin, claim } = await signIn();

  const response = await fetch(`${origin}${LOCAL_LAUNCH_PATH}`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ claim }),
    redirect: 'error',
  });

  await response.body?.cancel();

  if (!response.ok) throw new Error('Visor did not accept this terminal. Try again.');

  return {
    origin,
    cookie: response.headers
      .getSetCookie()
      .map((cookie) => cookie.split(';', 1)[0])
      .join('; '),
  };
};
