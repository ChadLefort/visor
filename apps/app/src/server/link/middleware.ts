import type { Context, MiddlewareHandler } from 'hono';
import { defineMiddleware } from 'hono/handler';

import type { PublicEnv } from '~/lib/http/middleware.server';
import { parseBody, readBodyBytes } from '~/lib/http/response.server';

import type { LinkCaller } from './group-document';
import type { LinkService } from './service';

export const UNKNOWN_INSTANCE = { error: 'Unknown linked instance.' };

export type LinkedEnv = PublicEnv & { Variables: { caller: LinkCaller } };

type Link = Pick<LinkService, 'claimed' | 'verified'>;

const signedBody = async (c: Context<LinkedEnv>, link: Link, limit?: number) => {
  const { method, headers } = c.req.raw;
  const url = new URL(c.req.url);

  if (!link.claimed(headers)) return undefined;

  const body = await readBodyBytes(c.req.raw, limit);
  const caller = link.verified({ method, path: `${url.pathname}${url.search}`, headers, body });

  if (!caller) return undefined;

  c.set('caller', caller);

  return body;
};

/**
 * Lets a call through only from a linked instance that signed it. Who it names and when are
 * checked before the body is read, so a stranger can't hold a request open by sending slowly. The
 * signature covers the body's exact bytes, so they're read here, once, and handed on unchanged
 * with the member they came from. Every failure answers alike.
 */
export const linked = (link: Link, limit?: number) =>
  defineMiddleware<LinkedEnv>(async (c, next) => {
    const body = await signedBody(c, link, limit);

    if (!body) return c.json(UNKNOWN_INSTANCE, 401);

    const { method, headers, signal } = c.req.raw;

    c.req.raw = new Request(c.req.raw.url, { method, headers, body: new Uint8Array(body), signal });

    await next();
  });

export const signedJson = <T extends object>(
  link: Link,
  parse: (input: Record<string, unknown>) => T,
  limit?: number,
): MiddlewareHandler<LinkedEnv, string, { out: { json: T } }> =>
  defineMiddleware<LinkedEnv>(async (c, next) => {
    const body = await signedBody(c, link, limit);

    if (!body) return c.json(UNKNOWN_INSTANCE, 401);

    c.req.addValidatedData('json', parse(parseBody(body)));

    await next();
  });
