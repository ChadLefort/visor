import { RequestError } from '@visor/shared/responses';

import { VM_GONE } from '~/server/vm-visors/passing';

export const isGone = (error: unknown) =>
  error instanceof RequestError && error.code === 'not-found';

export const refusalOf = (error: unknown) => {
  if (isGone(error)) return VM_GONE;

  return error instanceof RequestError && error.code === 'invalid-request'
    ? error.message
    : undefined;
};

export const orRefused = <T>(asked: Promise<T>) =>
  asked.catch((error: unknown) => {
    const refused = refusalOf(error);

    if (refused) return { refused };

    throw error;
  });

export const unlessRefused = <T>(asked: Promise<T>) =>
  asked.catch((error: unknown) => {
    if (!refusalOf(error)) throw error;

    return undefined;
  });
