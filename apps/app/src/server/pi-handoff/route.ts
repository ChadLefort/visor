import { PiForkInputSchema } from '@visor/shared/pi-handoff';
import { type Context, Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import * as z from 'zod/mini';

import {
  type ApiEnv,
  jsonBody,
  noQuery,
  paramOf,
  stillSignedIn,
} from '@/lib/http/middleware.server';
import type { OwnerPrincipal } from '@/server/auth/principal';
import { TICKET } from '@/server/conversations/paths';

import type { PiForkActions } from './actions';

const PATH = `${TICKET}/pi-fork` as const;
const SIGN_IN = 'Sign in to export a Pi session.';

// Exports are downloads, so they keep a stricter policy than ordinary app responses.
const exportHeaders = createMiddleware(async (c, next) => {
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

// An unreadable owner session cannot authorize a session export.
const authorized = (c: Context<ExportEnv>) => c.var.authorized().catch(() => false);

const exportFailure = (c: Context<ExportEnv>, error: unknown, artifact: boolean) => {
  if (artifact)
    return c.json({ error: 'This session export is unavailable for this owner and ticket.' }, 404);

  // Export errors explain what the owner can fix, like waiting for a reply to finish.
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
    kind: z.enum(['session.jsonl', 'command']),
  }),
);

type ExportEnv = ApiEnv & { Variables: { forkActions: PiForkActions } };

export const createPiForkRoutes = (readActions: () => Promise<PiForkActions>) => {
  const actions = createMiddleware<ExportEnv>(async (c, next) => {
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
      `${PATH}/:id/:kind`,
      actions,
      artifact,
      exportHeaders,
      stillSignedIn(SIGN_IN),
      noQuery('Session export takes no query parameters.'),
    )
    .get(PATH, (c) =>
      responseFor(c, async () => c.json(await c.var.forkActions.prepare(c.req.param('key')))),
    )
    .post(
      PATH,
      jsonBody(PiForkInputSchema, { message: 'Supply only requestId and checkpointId.' }),
      stillSignedIn(SIGN_IN),
      (c) =>
        responseFor(c, async (owner) =>
          c.json(await c.var.forkActions.create(owner.id, c.req.param('key'), c.req.valid('json'))),
        ),
    )
    .get(`${PATH}/:id/command`, (c) =>
      responseFor(
        c,
        async (owner) =>
          c.json(await c.var.forkActions.command(owner.id, c.req.param('key'), c.req.param('id'))),
        true,
      ),
    )
    .get(`${PATH}/:id/session.jsonl`, (c) =>
      responseFor(
        c,
        async (owner) => {
          const download = await c.var.forkActions.download(
            owner.id,
            c.req.param('key'),
            c.req.param('id'),
          );

          c.header('Content-Type', 'application/x-ndjson; charset=utf-8');
          c.header('Content-Disposition', `attachment; filename="${download.filename}"`);

          return c.body(download.jsonl);
        },
        true,
      ),
    );
};

export type PiForkApp = ReturnType<typeof createPiForkRoutes>;
