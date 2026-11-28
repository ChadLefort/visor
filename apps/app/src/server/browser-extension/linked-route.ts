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

import { noQuery } from '@/lib/http/middleware.server';
import { linked, type LinkedEnv } from '@/server/link/middleware';

import { deliveryFailure } from './delivery-error';
import { operationBody } from './route';
import type { BrowserExtensionService } from './service';

/** The largest body any linked operation takes, which the signature check reads before its route. */
const BODY_LIMIT = Math.max(
  ...Object.values(EXTENSION_LINK_OPERATIONS).map((operation) => operation.limit),
);

export const createExtensionLinkedRoutes = (
  service: BrowserExtensionService,
  link: Parameters<typeof linked>[0],
) =>
  new Hono<LinkedEnv>()
    .onError(deliveryFailure)
    .use('*', noQuery('Linked extension operations take no URL parameters.'))
    .use('*', linked(link, BODY_LIMIT))
    .post(
      EXTENSION_LINK_OPERATIONS[LINK_EXTENSION_CONTROL_LIST].suffix,
      operationBody(EXTENSION_LINK_OPERATIONS[LINK_EXTENSION_CONTROL_LIST]),
      async (c) => c.json(await service.control.linkedList(c.var.caller, c.req.valid('json'))),
    )
    .post(
      EXTENSION_LINK_OPERATIONS[LINK_EXTENSION_CONTROL_EXECUTE].suffix,
      operationBody(EXTENSION_LINK_OPERATIONS[LINK_EXTENSION_CONTROL_EXECUTE]),
      async (c) =>
        c.json(
          await service.control.linkedExecute(c.var.caller, c.req.valid('json'), c.req.raw.signal),
        ),
    )
    .post(
      EXTENSION_LINK_OPERATIONS[LINK_EXTENSION_CONVERSATIONS].suffix,
      operationBody(EXTENSION_LINK_OPERATIONS[LINK_EXTENSION_CONVERSATIONS]),
      async (c) => c.json(await service.linkedConversations(c.var.caller)),
    )
    .post(
      EXTENSION_LINK_OPERATIONS[LINK_EXTENSION_AUTHORIZE].suffix,
      operationBody(EXTENSION_LINK_OPERATIONS[LINK_EXTENSION_AUTHORIZE]),
      async (c) =>
        c.json(await service.linkedAuthorize(c.var.caller, c.req.valid('json').authorization)),
    )
    .post(
      EXTENSION_LINK_OPERATIONS[LINK_EXTENSION_CAPTURE].suffix,
      operationBody(EXTENSION_LINK_OPERATIONS[LINK_EXTENSION_CAPTURE]),
      async (c) => {
        const { authorization, capture } = c.req.valid('json');

        return c.json(
          await service.linkedCapture(c.var.caller, authorization, capture, c.req.raw.signal),
        );
      },
    );
