import { RequestError } from '@visor/shared/responses';

export const publicFailure = (error: unknown) => {
  if (error instanceof RequestError) {
    return { status: error.status, code: error.code, error: error.message };
  }

  return {
    status: 500,
    error: 'The request could not be completed. Check the local service and try again.',
  } as const;
};
