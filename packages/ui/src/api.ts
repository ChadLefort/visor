import { ErrorSchema } from '@visor/shared/responses';
import type { ErrorCode } from '@visor/shared/responses';
import { DetailedError, parseResponse } from 'hono/client';
import type { ClientResponse } from 'hono/client';
import * as z from 'zod/mini';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: ErrorCode,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const tagged = new Map<string, { etag: string; schema: unknown; value: unknown }>();

const TAGGED_MAX = 20;

const cachedValue = <T>(path: string, schema: z.core.$ZodType<T>, options?: RequestInit) => {
  const cached = options?.method ? undefined : tagged.get(path);

  // The value was parsed with this same schema when it arrived.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the cache holds every read's value, so only the schema identity check above ties it to T
  if (cached?.schema === schema) return { etag: cached.etag, value: cached.value as T };
};

const DetailSchema = z.object({ data: z.unknown() });

const apiErrorFrom = (status: number, data: unknown) => {
  const failure = ErrorSchema.safeParse(data);

  return failure.success
    ? new ApiError(failure.data.error, status, failure.data.code)
    : new ApiError(`Request failed (${status}). Please try again.`, status);
};

// The cause names the read and the fields that failed, never their values.
const unexpected = (cause?: { path: string; issues: { path: string; code: string }[] }) =>
  new Error('The server returned an unexpected response. Please refresh and try again.', {
    cause,
  });

export const request = async <T>(
  path: string,
  schema: z.core.$ZodType<T>,
  options?: RequestInit,
): Promise<T> => {
  const cached = cachedValue(path, schema, options);

  const response = await fetch(path, {
    ...options,
    credentials: 'same-origin',
    headers: {
      ...(cached ? { 'If-None-Match': cached.etag } : {}),
      ...Object.fromEntries(new Headers(options?.headers)),
      ...(options?.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });

  if (response.status === 304 && cached) return cached.value;

  if (!response.ok) throw apiErrorFrom(response.status, await response.json().catch(() => null));

  const parsed = z.safeParse(schema, await response.json().catch(() => null));

  if (!parsed.success) {
    throw unexpected({
      path,
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.map(String).join('.'),
        code: issue.code,
      })),
    });
  }

  const etag = response.headers.get('ETag');

  if (etag && !options?.method) {
    tagged.delete(path);
    tagged.set(path, { etag, schema, value: parsed.data });

    const [oldest] = tagged.keys();

    if (tagged.size > TAGGED_MAX && oldest !== undefined) tagged.delete(oldest);
  }

  return parsed.data;
};

export const post = <T>(path: string, schema: z.core.$ZodType<T>, body?: unknown) =>
  request(path, schema, {
    method: 'POST',
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

/** Unchecked Hono RPC response; only for routes served by this same build. */
export const call = async <T extends ClientResponse<unknown>>(pending: Promise<T>) => {
  const response = await pending;

  if (response.ok && !response.headers.get('Content-Type')?.includes('json')) {
    void response.body?.cancel().catch(() => {});
    throw unexpected();
  }

  return parseResponse(response).catch((error: unknown) => {
    if (!(error instanceof DetailedError)) throw error;

    const statusCode: unknown = error.statusCode;
    const detail = DetailSchema.safeParse(error.detail);

    throw apiErrorFrom(
      typeof statusCode === 'number' ? statusCode : 0,
      detail.success ? detail.data.data : undefined,
    );
  });
};

/**
 * For the page's head, before any module builds a schema: Zod's fast parsers compile with `new
 * Function`, which the page's policy refuses, so they stay off rather than trip it.
 */
export const jitlessScript = 'globalThis.__zod_globalConfig = { jitless: true };';

export const ticketPath = (key: string) => `/api/tickets/${encodeURIComponent(key)}`;

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong. Please try again.';
