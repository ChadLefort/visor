import { defineMiddleware } from 'hono/handler';

import type { PublicEnv } from '~/lib/http/middleware.server';
import { readBodyBytes } from '~/lib/http/response.server';

import type { LinkCaller } from './group-document';
import type { LinkService } from './service';

export const UNKNOWN_INSTANCE = { error: 'Unknown linked instance.' };

export type LinkedEnv = PublicEnv & { Variables: { caller: LinkCaller } };

/**
 * Lets a call through only from a linked instance that signed it. Who it names and when are
 * checked before the body is read, so a stranger can't hold a request open by sending slowly. The
 * signature covers the body's exact bytes, so they're read here, once, and handed on unchanged
 * with the member they came from. Every failure answers alike.
 */
export const linked = (link: Pick<LinkService, 'claimed' | 'verified'>, limit?: number) =>
  defineMiddleware<LinkedEnv>(async (c, next) => {
    const { method, headers, signal } = c.req.raw;
    const url = new URL(c.req.url);

    if (!link.claimed(headers)) return c.json(UNKNOWN_INSTANCE, 401);

    const body = await readBodyBytes(c.req.raw, limit);
    const caller = link.verified({ method, path: `${url.pathname}${url.search}`, headers, body });

    if (!caller) return c.json(UNKNOWN_INSTANCE, 401);

    c.set('caller', caller);
    c.req.raw = new Request(c.req.raw.url, { method, headers, body: new Uint8Array(body), signal });

    await next();
  });
