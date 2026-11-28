import {
  AuthorityConfirmSchema,
  SharingAddressSchema,
  SharingNameSchema,
  SharingSwitchSchema,
} from '@visor/shared/sharing';
import { Hono } from 'hono';

import { type ApiEnv, jsonBody, queryOf } from '@/lib/http/middleware.server';

import type { SharingService } from './service';

/** The owner's side of sharing on the home network, from Settings, Instances. */
export const createSharingRoutes = (sharing: SharingService) =>
  new Hono<ApiEnv>()
    .get('/sharing', async (c) => c.json(await sharing.view()))
    .post('/sharing', jsonBody(SharingSwitchSchema), async (c) =>
      c.json(await sharing.setEnabled(c.req.valid('json').enabled)),
    )
    .get('/sharing/name', queryOf(SharingNameSchema), async (c) =>
      c.json(await sharing.checkName(c.req.valid('query').name)),
    )
    .post('/sharing/name', jsonBody(SharingNameSchema), async (c) =>
      c.json(await sharing.setName(c.req.valid('json').name)),
    )
    .get('/sharing/nearby', async (c) => c.json(await sharing.nearby()))
    .get('/sharing/authority', async (c) => c.json(await sharing.authority()))
    .post('/sharing/phone', async (c) => c.json(await sharing.addPhone()))
    .post('/sharing/trust', async (c) => c.json(await sharing.trustOnThisMac()))
    .post('/sharing/authority/confirm', jsonBody(AuthorityConfirmSchema), async (c) =>
      c.json(await sharing.confirmAuthority(c.req.valid('json').fingerprint)),
    )
    .post('/sharing/address', jsonBody(SharingAddressSchema), async (c) =>
      c.json(await sharing.setOwnAddress(c.req.valid('json').address)),
    );

export type SharingApp = ReturnType<typeof createSharingRoutes>;
