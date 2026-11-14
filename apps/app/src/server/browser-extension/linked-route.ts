import {
  LINK_EXTENSION_AUTHORIZE,
  LINK_EXTENSION_CAPTURE,
  LINK_EXTENSION_CONVERSATIONS,
} from '@visor/shared/browser-extension';
import {
  LINK_EXTENSION_CONTROL_EXECUTE,
  LINK_EXTENSION_CONTROL_LIST,
} from '@visor/shared/browser-extension-control';
import { EXTENSION_LINK_OPERATIONS } from '@visor/shared/browser-extension-linked';
import { Hono } from 'hono';

import { noQuery, type PublicEnv } from '@/lib/http/middleware.server';

import { deliveryFailure } from './delivery-error';
import { operationBody } from './route';
import type { BrowserExtensionService } from './service';

export const createExtensionLinkedRoutes = (
  service: BrowserExtensionService,
  authorized: (headers: Headers) => boolean,
) =>
  new Hono<PublicEnv>()
    .onError(deliveryFailure)
    .use('*', noQuery('Linked extension operations take no URL parameters.'))
    .use('*', async (c, next) => {
      if (!authorized(c.req.raw.headers)) return c.json({ error: 'Unknown linked instance.' }, 401);

      await next();
    })
    .post(
      EXTENSION_LINK_OPERATIONS[LINK_EXTENSION_CONTROL_LIST].suffix,
      operationBody(EXTENSION_LINK_OPERATIONS[LINK_EXTENSION_CONTROL_LIST]),
      async (c) => c.json(await service.control.linkedList(c.req.raw.headers, c.req.valid('json'))),
    )
    .post(
      EXTENSION_LINK_OPERATIONS[LINK_EXTENSION_CONTROL_EXECUTE].suffix,
      operationBody(EXTENSION_LINK_OPERATIONS[LINK_EXTENSION_CONTROL_EXECUTE]),
      async (c) =>
        c.json(
          await service.control.linkedExecute(
            c.req.raw.headers,
            c.req.valid('json'),
            c.req.raw.signal,
          ),
        ),
    )
    .post(
      EXTENSION_LINK_OPERATIONS[LINK_EXTENSION_CONVERSATIONS].suffix,
      operationBody(EXTENSION_LINK_OPERATIONS[LINK_EXTENSION_CONVERSATIONS]),
      async (c) => c.json(await service.linkedConversations(c.req.raw.headers)),
    )
    .post(
      EXTENSION_LINK_OPERATIONS[LINK_EXTENSION_AUTHORIZE].suffix,
      operationBody(EXTENSION_LINK_OPERATIONS[LINK_EXTENSION_AUTHORIZE]),
      async (c) =>
        c.json(await service.linkedAuthorize(c.req.raw.headers, c.req.valid('json').authorization)),
    )
    .post(
      EXTENSION_LINK_OPERATIONS[LINK_EXTENSION_CAPTURE].suffix,
      operationBody(EXTENSION_LINK_OPERATIONS[LINK_EXTENSION_CAPTURE]),
      async (c) => {
        const { authorization, capture } = c.req.valid('json');

        return c.json(
          await service.linkedCapture(c.req.raw.headers, authorization, capture, c.req.raw.signal),
        );
      },
    );
