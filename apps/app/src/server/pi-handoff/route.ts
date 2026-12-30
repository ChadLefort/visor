import type { PiFork } from '@visor/shared/chats/pi-handoff';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { defineMiddleware } from 'hono/handler';
import * as z from 'zod/mini';

import { anyBody, noQuery, paramOf, stillSignedIn } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import type { OwnerPrincipal } from '~/server/auth/principal';
import { TICKET } from '~/server/conversations/paths';

export type PiForkActions = {
  create: (ownerId: string, ticketKey: string) => Promise<PiFork>;
  download: (ownerId: string, ticketKey: string, forkId: string) => Promise<string>;
};

const PATH = `${TICKET}/pi-fork` as const;
const SESSION = `${PATH}/:id/session.jsonl` as const;
const SIGN_IN = 'Sign in to export a Pi session.';

const exportHeaders = defineMiddleware(async (c, next) => {
  await next();

  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'no-referrer');
  c.header(
    'Content-Security-Policy',
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  );
});

const signIn = (c: Context<ExportEnv>) => c.json({ error: SIGN_IN }, 401);

const authorized = (c: Context<ExportEnv>) => c.var.authorized().catch(() => false);

const exportFailure = (c: Context<ExportEnv>, error: unknown, artifact: boolean) => {
  if (artifact) {
    return c.json({ error: 'This session export is unavailable for this owner and ticket.' }, 404);
  }

  return c.json(
    {
      error:
        error instanceof Error
          ? `Session export could not complete: ${error.message}`
          : 'Session export could not complete.',
    },
    409,
  );
};

const responseFor = async <R extends Response>(
  c: Context<ExportEnv>,
  work: (owner: OwnerPrincipal) => Promise<R>,
  artifact = false,
) => {
  try {
    const response = await work(c.var.session.owner);

    return (await authorized(c)) ? response : signIn(c);
  } catch (error) {
    return (await authorized(c)) ? exportFailure(c, error, artifact) : signIn(c);
  }
};

const artifact = paramOf(
  z.object({
    key: z.string(),
    id: z.string().check(z.regex(/^[a-f0-9]{64}$/)),
  }),
);

type ExportEnv = ApiEnv & { Variables: { forkActions: PiForkActions } };

export const createPiForkRoutes = (readActions: () => Promise<PiForkActions>) => {
  const actions = defineMiddleware<ExportEnv>(async (c, next) => {
    c.set('forkActions', await readActions());
    await next();
  });

  return new Hono<ExportEnv>()
    .use(
      PATH,
      actions,
      exportHeaders,
      stillSignedIn(SIGN_IN),
      noQuery('Session export takes no query parameters.'),
    )
    .all(
      SESSION,
      actions,
      artifact,
      exportHeaders,
      stillSignedIn(SIGN_IN),
      noQuery('Session export takes no query parameters.'),
    )
    .post(PATH, anyBody, stillSignedIn(SIGN_IN), (c) =>
      responseFor(c, async (owner) =>
        c.json(await c.var.forkActions.create(owner.id, c.req.param('key'))),
      ),
    )
    .get(SESSION, (c) =>
      responseFor(
        c,
        async (owner) => {
          const key = c.req.param('key');
          const jsonl = await c.var.forkActions.download(owner.id, key, c.req.param('id'));

          c.header('Content-Type', 'application/x-ndjson; charset=utf-8');
          c.header('Content-Disposition', `attachment; filename="${key}-pi-context.jsonl"`);

          return c.body(jsonl);
        },
        true,
      ),
    );
};

export type PiForkApp = ReturnType<typeof createPiForkRoutes>;
