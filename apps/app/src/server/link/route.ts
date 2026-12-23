import { withInstanceColor } from '@visor/shared/link/instances';
import {
  LinkInviteSchema,
  LinkJoinSchema,
  LinkMemberChoiceSchema,
  LinkRestartSchema,
  LinkSyncChoiceSchema,
  PairingChoiceSchema,
  PairingStartSchema,
} from '@visor/shared/link/link';
import { Hono } from 'hono';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { within } from '~/server/cache/promises';
import type { Application } from '~/server/runtime/application.ts';

const VMS_MS = 2500;

export const createLinkRoutes = (
  link: Application['link'],
  instances: Application['instances'],
  pairing: Application['pairing'],
) =>
  new Hono<ApiEnv>()
    .get('/link/pairing', (c) => c.json(pairing.view()))
    .post('/link/pairing', jsonBody(PairingStartSchema), async (c) =>
      c.json(await pairing.start(c.req.valid('json'))),
    )
    .post('/link/pairing/match', jsonBody(PairingChoiceSchema), async (c) =>
      c.json(await pairing.match(c.req.valid('json').id)),
    )
    .post('/link/pairing/approve', jsonBody(PairingChoiceSchema), async (c) =>
      c.json(await pairing.approve(c.req.valid('json').id)),
    )
    .post('/link/pairing/deny', jsonBody(PairingChoiceSchema), async (c) =>
      c.json(await pairing.deny(c.req.valid('json').id)),
    )
    .post('/link/pairing/cancel', jsonBody(PairingChoiceSchema), async (c) =>
      c.json(await pairing.cancel(c.req.valid('json').id)),
    )
    .get('/instances/status', async (c) => {
      const url = c.req.query('url');

      if (url) return c.json({ online: await instances.check(url) });

      return c.json(await instances.all(c.req.query('refresh') === 'true'));
    })
    .get('/link', async (c) => {
      await within(link.loadVms(), VMS_MS, undefined);

      const view = link.view();

      return c.json(view.linked ? { ...view, members: view.members.map(withInstanceColor) } : view);
    })
    .get('/link/now', async (c) =>
      c.json(
        (await link.linkedNow()).map((now) => ({
          ...now,
          instance: withInstanceColor(now.instance),
        })),
      ),
    )
    .get('/link/backends', async (c) => c.json(await link.backends(c.req.query('url'))))
    .post('/link/restart', jsonBody(LinkRestartSchema), async (c) =>
      c.json(await link.restartBackend(c.req.valid('json'))),
    )
    .post('/link/invite', jsonBody(LinkInviteSchema), async (c) =>
      c.json(await link.invite(c.req.valid('json'))),
    )
    .post('/link/join', jsonBody(LinkJoinSchema), async (c) =>
      c.json(await link.join(c.req.valid('json'))),
    )
    .post('/link/master', jsonBody(LinkMemberChoiceSchema), async (c) =>
      c.json(await link.setMaster(c.req.valid('json'))),
    )
    .post('/link/sync', jsonBody(LinkSyncChoiceSchema), async (c) =>
      c.json(await link.setSync(c.req.valid('json'))),
    )
    .post('/link/remove', jsonBody(LinkMemberChoiceSchema), async (c) =>
      c.json(await link.remove(c.req.valid('json'))),
    )
    .post('/link/sign-in', jsonBody(LinkMemberChoiceSchema), async (c) =>
      c.json(await link.signIn(c.req.valid('json'))),
    );

export type LinkApp = ReturnType<typeof createLinkRoutes>;
