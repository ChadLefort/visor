import { DeploySelectionSchema } from '@visor/shared/cli/deploy';
import type { DeployEvent, DeploySelection } from '@visor/shared/cli/deploy';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { stream } from 'hono/streaming';

import { failure, jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { json } from '~/lib/http/response.server';
import { DEPLOY_BUSY, DeployError } from '~/server/deploy/deploy';
import type { createDeploy } from '~/server/deploy/deploy';

type Deploys = { deploy: ReturnType<typeof createDeploy> };

const LOST_PARTWAY =
  'Visor lost touch with visor partway through, so more workflows may have started. Recent deploys shows what did.';

const streamDispatch = (c: Context, app: Deploys, selection: DeploySelection) => {
  c.header('Content-Type', 'application/x-ndjson');
  c.header('Cache-Control', 'no-store');

  return stream(c, async (out) => {
    let started = false;

    const send = (event: DeployEvent) => {
      started ||= event.type === 'result';
      void out.writeln(JSON.stringify(event));
    };

    try {
      await app.deploy.dispatch(selection, send);
    } catch (error) {
      const refused =
        error instanceof DeployError ? error.message : 'visor couldn’t start the deploy.';

      send({ type: 'error', message: started ? LOST_PARTWAY : refused });
    }
  });
};

export const createDeployRoutes = (app: Deploys) =>
  new Hono<ApiEnv>()
    .onError((error, c) =>
      error instanceof DeployError ? json(502, { error: error.message }) : failure(error, c),
    )
    .use('/deploy/*', async (c, next) => {
      if (!(await app.deploy.status()).available) {
        return json(404, { error: 'This visor doesn’t deploy.' });
      }

      await next();
    })
    .get('/deploy/options', async (c) => c.json(await app.deploy.options(c.req.raw.signal)))
    .get('/deploy/runs', async (c) => c.json(await app.deploy.runs(c.req.raw.signal)))
    .post('/deploy/plan', jsonBody(DeploySelectionSchema), async (c) =>
      c.json(await app.deploy.plan(c.req.valid('json'), c.req.raw.signal)),
    )
    .post('/deploy/dispatch', jsonBody(DeploySelectionSchema), (c) => {
      if (app.deploy.busy()) return c.json({ error: DEPLOY_BUSY }, 409);

      return streamDispatch(c, app, c.req.valid('json'));
    });

export type DeployApp = ReturnType<typeof createDeployRoutes>;
