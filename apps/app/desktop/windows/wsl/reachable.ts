import { AUTH_ENDPOINTS, AuthMethodsSchema } from '@visor/shared/auth/auth';
import * as z from 'zod/mini';

const REQUEST_MS = 2000;
const WAIT_MS = 15_000;
const POLL_MS = 250;

const MethodsSchema = z.object(AuthMethodsSchema.shape);

const answersAsVisor = async (origin: string, signal: AbortSignal) => {
  try {
    const response = await fetch(`${origin}${AUTH_ENDPOINTS.authMethods}`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_MS)]),
    });

    return response.ok && MethodsSchema.safeParse(await response.json()).success;
  } catch {
    signal.throwIfAborted();

    return false;
  }
};

// oxlint-disable-next-line visor/comments -- WSL forwards a distro's new port to Windows a moment after it opens
/** Also keeps the one-time sign-in from going to another program that has the port on Windows. */
export const waitForVisor = async (origin: string, signal: AbortSignal) => {
  const started = performance.now();

  while (!(await answersAsVisor(origin, signal))) {
    if (performance.now() - started > WAIT_MS) return false;

    await Bun.sleep(POLL_MS);
  }

  return true;
};
