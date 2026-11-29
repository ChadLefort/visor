import { BACKGROUND_CONTEXT, withAbortSignal } from '@earendil-works/chord/context';
import { sValidator } from '@hono/standard-validator';
import { getLogger } from '@logtape/logtape';
import { WorkflowControlError } from '@visor/shared/responses';
import type { Context, ErrorHandler, MiddlewareHandler } from 'hono';
import { createMiddleware } from 'hono/factory';
import type * as z from 'zod';

import type { OwnerSession } from '~/server/auth/principal';

import { publicFailure } from '../public-error.server';
import { logRequest } from './request-log.server';
import { body, json, readBody, securityHeaders } from './response.server';

const logger = getLogger(['visor', 'http']);

/** Every request: the client's transport address, which only sign-in's attempt count reads. */
export type PublicEnv = { Bindings: { address: string } };

/** A signed-in request: its session, and a recheck that the same session is still signed in. */
export type ApiEnv = PublicEnv & {
  Variables: { session: OwnerSession; authorized: () => Promise<boolean> };
};

export const requestLog = createMiddleware(logRequest);

/** The context a route's work runs in, cancelled when its request is. */
export const requestContext = (c: Context) => withAbortSignal(c.req.raw.signal, BACKGROUND_CONTEXT);

/** The app's security headers on every answer, and nothing stored, unless the route set its own. */
export const apiHeaders = createMiddleware(async (c, next) => {
  await next();

  const { headers } = c.res;

  for (const [name, value] of Object.entries(securityHeaders()))
    if (!headers.has(name)) headers.set(name, value);

  if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-store');
});

/**
 * Expected route errors return their public status and message. An unexpected one answers a fixed
 * message and logs only its kind and origin, since its message can hold query parameters; a native
 * failure names itself by code and call.
 */
export const failure: ErrorHandler = (error, c) => {
  const { status, ...response } = publicFailure(error);

  if (status === 500) {
    const { code, syscall } = error as { code?: unknown; syscall?: unknown };
    const kind = [error.name, code, syscall].filter((part) => typeof part === 'string').join(' ');

    const frames = (error.stack ?? '')
      .split('\n')
      .filter((line) => /^\s+at |^[\w$.<>]*@/.test(line))
      .slice(0, 12)
      .join('\n');

    if (c.req.raw.signal.aborted && error.name === 'AbortError') {
      logger.debug('{method} {route} stopped with {kind} after its client went away: {frames}', {
        method: c.req.method,
        route: c.req.routePath,
        kind,
        frames,
      });

      return json(status, response);
    }

    logger.error('{method} {route} failed with {kind}: {frames}', {
      method: c.req.method,
      route: c.req.routePath,
      kind,
      frames,
      // Not in the message, which can hold query parameters; only error reports read it.
      error,
    });
  }

  return json(status, response);
};

type BodyOptions = {
  /** Read for any problem whose schema has no message of its own; see `parseRequest`. */
  message?: string;
  /** Bytes read before the request is refused as too large. */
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
  createMiddleware(async (c, next) => {
    c.req.addValidatedData('json', await body(c.req.raw, schema, options));
    await next();
  });

/** Like `jsonBody`, checked by a feature's `parseX` built on `parseRequest`. */
export const parsedBody = <T extends object>(
  parse: (input: Record<string, unknown>) => T,
  limit?: number,
): JsonBody<T, T> =>
  createMiddleware(async (c, next) => {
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

/** A body that's read, and bounded, like any other, for an action that takes no input. */
export const anyBody = createMiddleware(async (c, next) => {
  await readBody(c.req.raw);
  await next();
});

/** Checks the session again after slow work like reading the body, so a sign-out meanwhile wins. */
export const stillSignedIn = (message: string) =>
  createMiddleware<ApiEnv>(async (c, next) => {
    // A lookup that fails, as when the request goes away, isn't a session either.
    if (!(await c.var.authorized().catch(() => false))) return json(401, { error: message });

    await next();
  });

/**
 * Path parameters checked against `schema`. A path whose don't fit isn't one of this route's, so
 * it's answered like any unknown path, or by `refused` where the feature says so itself.
 */
export const paramOf = <S extends z.core.$ZodType>(
  schema: S,
  refused: (c: Context) => Response | Promise<Response> = (c) => c.notFound(),
) =>
  sValidator('param', schema, (result, c) => {
    if (!result.success) return refused(c);
  });

export const noQuery = (message: string) =>
  createMiddleware(async (c, next) => {
    if (new URL(c.req.url).searchParams.size) return json(400, { error: message });

    await next();
  });

/** Query parameters checked against `schema`, answering 400 with its first problem's message. */
export const queryOf = <S extends z.core.$ZodType>(schema: S) =>
  sValidator('query', schema, (result) => {
    if (!result.success)
      throw new WorkflowControlError(
        'invalid-request',
        result.error[0]?.message ?? 'Provide a valid request.',
      );
  });
