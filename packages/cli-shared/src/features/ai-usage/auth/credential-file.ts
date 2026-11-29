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
  signedOut: (response: Response) => Promise<boolean>;
  save: (tokens: Tokens) => Login | null;
  afterSignOut: () => Login | 'sign-in-required';
};

export const settleRefresh = async <Tokens, Login>(
  request: Promise<Response>,
  throwIfCompromised: () => void,
  answer: RefreshAnswer<Tokens, Login>,
) => {
  const response = await request.catch(() => null);

  if (!response) return null;

  if (response.ok) {
    const refreshed = answer.tokens.safeParse(await response.json().catch(() => null));

    if (!refreshed.success) return null;

    throwIfCompromised();

    return answer.save(refreshed.data);
  }

  return (await answer.signedOut(response)) ? answer.afterSignOut() : null;
};
