import { ApplyCouncilSchema, EditCouncilSchema } from '@visor/shared/agents/council';
import { Hono } from 'hono';
import * as z from 'zod';

import { jsonBody, paramOf, queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { TICKET } from '~/server/conversations/paths';
import type { Application } from '~/server/runtime/application.ts';

const RUN = `${TICKET}/council/runs/:run` as const;

const run = paramOf(z.object({ key: z.string(), run: z.string().min(1).max(200) }));

const DismissSchema = z.strictObject({ id: z.string().min(1).max(200) });

export const createCouncilListRoutes = (app: Pick<Application, 'council'>) =>
  new Hono<ApiEnv>().get(
    '/councils',
    queryOf(
      z.object({ project: z.string().max(4096).optional(), all: z.literal('true').optional() }),
    ),
    async (c) => {
      const { project, all } = c.req.valid('query');

      return c.json({
        councils: all ? await app.council.listAll() : await app.council.listFor(project),
      });
    },
  );

/** Starting again starts nothing twice. */
export const createCouncilRoutes = (app: Pick<Application, 'council'>) =>
  new Hono<ApiEnv>()
    .get(`${TICKET}/councils`, async (c) =>
      c.json({ councils: await app.council.list(c.req.param('key')) }),
    )
    .post(
      `${TICKET}/council`,
      jsonBody(EditCouncilSchema, { message: 'Say what the council works on, and its lineup.' }),
      async (c) => c.json(await app.council.edit(c.req.param('key'), c.req.valid('json'))),
    )
    // Start names what the owner saw, so a proposal changed since then isn't started unseen.
    .post(
      `${TICKET}/council/start`,
      jsonBody(EditCouncilSchema, { message: 'Send the council you are starting.' }),
      async (c) => c.json(await app.council.start(c.req.param('key'), c.req.valid('json'))),
    )
    .post(
      `${TICKET}/council/dismiss`,
      jsonBody(DismissSchema, { message: 'Send the council you are dismissing.' }),
      async (c) => c.json(await app.council.dismiss(c.req.param('key'), c.req.valid('json').id)),
    )
    .post(`${RUN}/stop`, run, async (c) => {
      const { key, run: id } = c.req.valid('param');

      return c.json(await app.council.stop(key, id));
    })
    .post(
      `${RUN}/apply`,
      run,
      jsonBody(ApplyCouncilSchema, { message: 'Pick what to apply.' }),
      async (c) => {
        const { key, run: id } = c.req.valid('param');

        return c.json(await app.council.apply(key, id, c.req.valid('json')));
      },
    );
