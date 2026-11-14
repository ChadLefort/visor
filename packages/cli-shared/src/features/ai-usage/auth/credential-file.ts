import { lstatSync } from 'node:fs';

import { withJsonFileLock, writeJsonFile } from '@visor/cli-shared/utils/json-file';
import type { z } from 'zod';

/** One refresh of a credential file at a time: shared within this process, locked across others. */
export const createFileRefresher = <T>() => {
  const running = new Map<string, Promise<T | null>>();

  return (path: string, refresh: (throwIfCompromised: () => void) => Promise<T>) => {
    const pending = running.get(path);

    if (pending) return pending;

    const next = withJsonFileLock(path, refresh).finally(() => running.delete(path));

    running.set(path, next);

    return next;
  };
};

/** Replaces a CLI's credential file atomically, keeping its mode, and never through a second link. */
export const replaceCredentialFile = (path: string, data: Record<string, unknown>) => {
  const stat = lstatSync(path);

  return stat.isFile() && stat.nlink === 1 && writeJsonFile(path, data, stat.mode & 0o777);
};

type RefreshAnswer<Tokens, Login> = {
  tokens: z.ZodType<Tokens>;
  /** Whether a refused refresh means the login is gone for good. */
  signedOut: (response: Response) => Promise<boolean>;
  /** Writes the new tokens back and gives the login to use. */
  save: (tokens: Tokens) => Login | null;
  /** What's left once the login is gone: another reader's newer login, else sign in again. */
  afterSignOut: () => Login | 'sign-in-required';
};

/**
 * What a token endpoint's answer means for a CLI's login. Null for anything that may work later:
 * an endpoint out of reach, an answer Visor can't read, or a refusal that isn't a sign-out.
 */
export const settleRefresh = async <Tokens, Login>(
  request: Promise<Response>,
  throwIfCompromised: () => void,
  answer: RefreshAnswer<Tokens, Login>,
) => {
  const response = await request.catch(
    () => /* An endpoint out of reach may answer next time; the login stays as it is. */ null,
  );

  if (!response) return null;

  if (response.ok) {
    const refreshed = answer.tokens.safeParse(
      await response
        .json()
        .catch(() => /* Malformed token JSON cannot replace the saved credential. */ null),
    );

    if (!refreshed.success) return null;

    throwIfCompromised();

    return answer.save(refreshed.data);
  }

  return (await answer.signedOut(response)) ? answer.afterSignOut() : null;
};
