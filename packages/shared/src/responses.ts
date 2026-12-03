import * as z from 'zod/mini';

import { objectKeys } from './object-keys';

export const OkSchema = z.object({ ok: z.literal(true) });

export const ERROR_STATUS = {
  'invalid-request': 400,
  'incorrect-password': 400,
  'authentication-required': 401,
  'settings-conflict': 400,
  // config.json doesn't read, so nothing may be saved over it until the owner fixes it.
  'settings-file-invalid': 422,
  'not-found': 404,
  'body-timeout': 408,
  stale: 409,
  'managed-conflict': 409,
  unavailable: 503,
  'internal-error': 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

/** An expected request failure. Its wording never determines its status or identity. */
export class RequestError extends Error {
  readonly status;

  constructor(
    readonly code: ErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'RequestError';
    this.status = ERROR_STATUS[code];
  }
}

export const ErrorSchema = z.object({
  error: z.string(),
  code: z.optional(z.enum(objectKeys(ERROR_STATUS))),
});

type ControlCode = 'invalid-request' | 'not-found' | 'stale' | 'unavailable';

export class WorkflowControlError extends RequestError {
  constructor(code: ControlCode, message: string) {
    super(code, message);
    this.name = 'WorkflowControlError';
  }
}

export const parseRequest = <S extends z.core.$ZodType>(
  schema: S,
  value: unknown,
  message?: string,
): z.output<S> => {
  const result = z.safeParse(schema, value, message ? { error: () => message } : undefined);

  if (result.success) return result.data;

  throw new WorkflowControlError(
    'invalid-request',
    result.error.issues[0]?.message ?? 'Provide a valid request.',
  );
};
