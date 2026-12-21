import { BACKGROUND_CONTEXT, withAbortSignal } from '@earendil-works/chord/context';
import { sValidator } from '@hono/standard-validator';
import { getLogger } from '@logtape/logtape';
import { RequestError } from '@visor/shared/responses';
import type { Context, Env, ErrorHandler, MiddlewareHandler } from 'hono';
import { etag } from 'hono/etag';
import { defineMiddleware } from 'hono/handler';
import { routePath } from 'hono/route';
import type * as z from 'zod';

import type { OwnerSession } from '~/server/auth/principal';

import { publicFailure } from '../public-error.server';
import { logRequest } from './request-log.server';
import { body, json, readBody, securityHeaders } from './response.server';

const logger = getLogger(['visor', 'http']);

export type PublicEnv = { Bindings: { address: string } };

export type ApiEnv = PublicEnv & {
  Variables: { session: OwnerSession; authorized: () => Promise<boolean> };
};

export const requestLog = defineMiddleware(logRequest);

export const requestContext = (c: Context) => withAbortSignal(c.req.raw.signal, BACKGROUND_CONTEXT);

export const apiHeaders = defineMiddleware(async (c, next) => {
  await next();

  const { headers } = c.res;

  for (const [name, value] of Object.entries(securityHeaders())) {
    if (!headers.has(name)) headers.set(name, value);
  }

  if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-store');
});

const tagged = etag({ weak: true });

// oxlint-disable-next-line visor/comments -- hono's etag reads the whole body, which an event stream never ends
// Only a JSON answer is read whole to name its version, and not one streamed as it is.
export const jsonVersions = defineMiddleware(async (c, next) => {
  await next();

  const { headers } = c.res;

  if (
    headers.get('Content-Type')?.startsWith('application/json') &&
    !headers.has('Content-Encoding')
  ) {
    await tagged(c, async () => {});
  }
});

export const failure: ErrorHandler = (error, c) => {
  const { status, ...response } = publicFailure(error);

  if (status === 500) {
    const code = 'code' in error ? error.code : undefined;
    const syscall = 'syscall' in error ? error.syscall : undefined;
    const kind = [error.name, code, syscall].filter((part) => typeof part === 'string').join(' ');

    const frames = (error.stack ?? '')
      .split('\n')
      .filter((line) => /^\s+at |^[\w$.<>]*@/.test(line))
      .slice(0, 12)
      .join('\n');

    if (c.req.raw.signal.aborted && error.name === 'AbortError') {
      logger.debug('{method} {route} stopped with {kind} after its client went away: {frames}', {
        method: c.req.method,
        route: routePath(c),
        kind,
        frames,
      });

      return json(status, response);
    }

    logger.error('{method} {route} failed with {kind}: {frames}', {
      method: c.req.method,
      route: routePath(c),
      kind,
      frames,
      // Not in the message, which can hold query parameters; only error reports read it.
      error,
    });
  }

  return json(status, response);
};

type BodyOptions = {
  message?: string;
  limit?: number;
};

type JsonBody<In, Out> = MiddlewareHandler<
  PublicEnv,
  string,
  { in: { json: In }; out: { json: Out } }
>;

/**
 * The request's JSON object, read up to `limit` bytes and checked against `schema`, for
 * `c.req.valid('json')`. It reads the body itself rather than through Hono's `bodyLimit` and
 * validators, which trust a Content-Length, wait out a stalled body past shutdown and only read
 * bodies sent as `application/json`.
 */
export const jsonBody = <S extends z.core.$ZodType<object>>(
  schema: S,
  options?: BodyOptions,
): JsonBody<z.input<S>, z.output<S>> =>
  defineMiddleware(async (c, next) => {
    c.req.addValidatedData('json', await body(c.req.raw, schema, options));
    await next();
  });

export const parsedBody = <T extends object>(
  parse: (input: Record<string, unknown>) => T,
  limit?: number,
): JsonBody<T, T> =>
  defineMiddleware(async (c, next) => {
    c.req.addValidatedData('json', parse(await readBody(c.req.raw, limit)));
    await next();
  });

export const afterWrites =
  (wrote: () => void): MiddlewareHandler<ApiEnv> =>
  async (c, next) => {
    try {
      await next();
    } finally {
      if (c.req.method === 'POST') wrote();
    }
  };

export const anyBody = defineMiddleware(async (c, next) => {
  await readBody(c.req.raw);
  await next();
});

// A lookup that fails, as when the request goes away, isn't a session either.
const signedIn = (c: Context<ApiEnv>) => c.var.authorized().catch(() => false);

/** Checks the session again after slow work like reading the body, so a sign-out meanwhile wins. */
export const stillSignedIn = (message: string) =>
  defineMiddleware<ApiEnv>(async (c, next) => {
    if (!(await signedIn(c))) return json(401, { error: message });

    await next();
  });

export const signedInAfter = (message: string) =>
  defineMiddleware<ApiEnv>(async (c, next) => {
    await next();

    if (await signedIn(c)) return;

    // oxlint-disable-next-line visor/comments -- Hono keeps prior response headers unless c.res is cleared
    // Cleared first, or Hono carries the route's headers over to the refusal.
    c.res = undefined;
    c.res = json(401, { error: message });
  });

export const inFlightLimit = <E extends Env>(max: number, busy: (c: Context<E>) => Response) => {
  let inFlight = 0;

  return defineMiddleware<E>(async (c, next) => {
    if (inFlight >= max) return busy(c);

    inFlight++;

    try {
      await next();
    } finally {
      inFlight--;
    }
  });
};

export const paramOf = <S extends z.core.$ZodType>(
  schema: S,
  refused: (c: Context) => Response | Promise<Response> = (c) => c.notFound(),
) =>
  sValidator('param', schema, (result, c) => {
    if (!result.success) return refused(c);
  });

export const noQuery = (message: string) =>
  defineMiddleware(async (c, next) => {
    if (new URL(c.req.url).searchParams.size) return json(400, { error: message });

    await next();
  });

export const queryOf = <S extends z.core.$ZodType>(schema: S) =>
  sValidator('query', schema, (result) => {
    if (!result.success) {
      throw new RequestError(
        'invalid-request',
        result.error[0]?.message ?? 'Provide a valid request.',
      );
    }
  });
