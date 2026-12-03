import { DeploySelectionSchema } from '@visor/shared/cli/deploy';
import type { DeployEvent, DeploySelection } from '@visor/shared/cli/deploy';
import { Hono } from 'hono';

import { failure, jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { json } from '~/lib/http/response.server';
import { DEPLOY_BUSY, DeployError } from '~/server/deploy/deploy';
import type { createDeploy } from '~/server/deploy/deploy';

type Deploys = { deploy: ReturnType<typeof createDeploy> };

const encoder = new TextEncoder();

const LOST_PARTWAY =
  'Visor lost touch with visor partway through, so more workflows may have started. Recent deploys shows what did.';

// Each workflow reaches the page as visor starts it. A page that goes away stops hearing about
// the rest, but the deploy carries on.
const streamDispatch = (app: Deploys, selection: DeploySelection) => {
  let open = true;
  let started = false;

  const stream = new ReadableStream<Uint8Array>({
    start: (controller) => {
      const send = (event: DeployEvent) => {
        started ||= event.type === 'result';

        if (!open) return;

        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          open = false;
        }
      };

      void app.deploy
        .dispatch(selection, send)
        .catch((error: unknown) => {
          // Once a workflow has gone out, a failure can't promise the rest didn't.
          if (started) return send({ type: 'error', message: LOST_PARTWAY });

          send({
            type: 'error',
            message:
              error instanceof DeployError ? error.message : 'visor couldn’t start the deploy.',
          });
        })
        .finally(() => {
          if (open) controller.close();
        });
    },
    cancel: () => {
      open = false;
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson',
      'Cache-Control': 'no-store',
    },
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
      // Refused before anything streams, so the page knows nothing new started.
      if (app.deploy.busy()) return c.json({ error: DEPLOY_BUSY }, 409);

      return streamDispatch(app, c.req.valid('json'));
    });

export type DeployApp = ReturnType<typeof createDeployRoutes>;
