import { CRON_ID, CronEnabledSchema, CronPreviewSchema } from '@visor/shared/crons/crons';
import { Hono } from 'hono';
import * as z from 'zod';

import {
  anyBody,
  jsonBody,
  noQuery,
  paramOf,
  parsedBody,
  stillSignedIn,
} from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { json } from '~/lib/http/response.server';

import type { CronActions } from './actions';
import { parseCronEdit, parseCronInput } from './documents';

type Crons = Pick<
  CronActions,
  'createCron' | 'editCron' | 'setCronEnabled' | 'runCron' | 'deleteCron' | 'previewCron'
>;

const notFound = () => json(404, { error: 'Cron endpoint not found.' });
const cron = paramOf(z.object({ id: z.string().regex(CRON_ID) }), notFound);
const signedIn = stillSignedIn('Sign in to manage crons.');

export const createCronRoutes = (app: Crons) =>
  new Hono<ApiEnv>()
    .basePath('/crons')
    .use(noQuery('Cron actions take no query parameters.'))
    .post('/', parsedBody(parseCronInput), signedIn, async (c) =>
      c.json(await app.createCron(c.req.valid('json'), c.var.session.owner), 201),
    )
    .post(
      '/preview',
      jsonBody(CronPreviewSchema, { message: 'Provide a schedule and a time zone.' }),
      signedIn,
      (c) => c.json(app.previewCron(c.req.valid('json'))),
    )
    .post('/:id/edit', cron, parsedBody(parseCronEdit), signedIn, async (c) =>
      c.json(await app.editCron(c.req.valid('param').id, c.req.valid('json'))),
    )
    .post('/:id/enabled', cron, jsonBody(CronEnabledSchema), signedIn, async (c) =>
      c.json(await app.setCronEnabled(c.req.valid('param').id, c.req.valid('json'))),
    )
    .post('/:id/run', cron, anyBody, signedIn, async (c) =>
      c.json(await app.runCron(c.req.valid('param').id)),
    )
    .post('/:id/delete', cron, anyBody, signedIn, async (c) =>
      c.json(await app.deleteCron(c.req.valid('param').id)),
    )
    .all('*', (c) =>
      c.req.method === 'POST' ? notFound() : c.json({ error: 'Use POST for crons.' }, 405),
    );

export type CronsApp = ReturnType<typeof createCronRoutes>;
