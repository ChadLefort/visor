import {
  EXTENSION_CLIENT_STATUS,
  EXTENSION_SECRET,
  ExtensionAckSchema,
  ExtensionClientOriginSchema,
  ExtensionPairingCreateSchema,
  ExtensionReceiverPollSchema,
  ExtensionReceiverSchema,
} from '@visor/shared/browser/browser-extension';
import {
  EXTENSION_CLIENT_OPERATIONS,
  isExtensionClientOperation,
} from '@visor/shared/browser/browser-extension-client';
import {
  ExtensionControlLookupSchema,
  MAX_CONTROL_GRANTS,
} from '@visor/shared/browser/browser-extension-control';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { defineMiddleware } from 'hono/handler';
import * as z from 'zod/mini';

import {
  inFlightLimit,
  jsonBody,
  noQuery,
  paramOf,
  signedInAfter,
  stillSignedIn,
} from '~/lib/http/middleware.server';
import type { ApiEnv, PublicEnv } from '~/lib/http/middleware.server';
import { createKeyedRateLimit } from '~/server/runtime/rate-limit';

import { deliveryFailure } from './delivery-error';
import type { BrowserExtensionService } from './service';

type ClientEnv = PublicEnv & {
  Variables: { authorized: () => Promise<boolean>; pairingId: string };
};

const signedOut = 'Sign in before managing the browser extension.';

export const operationBody = <S extends z.core.$ZodType<object>>(operation: {
  request: S;
  limit: number;
}) => jsonBody(operation.request, { limit: operation.limit });

const limited = (c: Context<ClientEnv>) =>
  c.json(
    { error: 'Too many extension requests. Try again shortly.' },
    EXTENSION_CLIENT_STATUS.busy,
  );

const budget = (concurrent: number, perMinute: number) => ({
  gate: inFlightLimit(concurrent, limited),
  requests: createKeyedRateLimit({ limit: perMinute }),
});

export const createExtensionClientRoutes = (service: BrowserExtensionService) => {
  const budgets = {
    public: budget(8, 120),
    // oxlint-disable-next-line visor/comments -- own budget keeps unauthenticated callers from exhausting captures
    // A paired extension's captures have room of their own, so requests from anyone who can reach
    // the address can't use it up.
    capture: budget(8, 120),
    control: budget(24 + MAX_CONTROL_GRANTS, 900),
  };

  const admitted = defineMiddleware<ClientEnv>(async (c, next) => {
    const bearer = c.req.header('authorization')?.match(/^Bearer (.*)$/s)?.[1];
    // Only a well-formed token is looked up; anything else is a request without one.
    const token = bearer && EXTENSION_SECRET.test(bearer) ? bearer : undefined;

    const id = token
      ? await service.pairings.authorize(token, c.req.header('origin') ?? '')
      : undefined;

    const capture = c.req.path.endsWith(EXTENSION_CLIENT_OPERATIONS.captures.path);
    const kind = id ? (capture ? 'capture' : 'control') : 'public';
    const { gate, requests } = budgets[kind];

    if (requests.full(kind)) return limited(c);

    if (id) c.set('pairingId', id);

    return gate(c, async () => {
      requests.take(kind);
      await next();
    });
  });

  const capability = defineMiddleware<ClientEnv>(async (c, next) => {
    const id = c.get('pairingId');
    const origin = c.req.header('origin') ?? '';

    if (!id) {
      return c.json(
        { error: 'Pair this extension in Visor Settings first.' },
        EXTENSION_CLIENT_STATUS.unpaired,
      );
    }

    c.set(
      'authorized',
      async () => !c.req.raw.signal.aborted && (await service.pairings.active(id, origin)),
    );
    await next();
  });

  return new Hono<ClientEnv>()
    .onError(deliveryFailure)
    .use('*', async (c, next) => {
      const origin = ExtensionClientOriginSchema.safeParse(c.req.header('origin'));

      if (!origin.success || c.req.header('cookie') !== undefined) {
        return c.json(
          { error: 'Only the paired Chrome extension can use this API, without cookies.' },
          EXTENSION_CLIENT_STATUS.forbidden,
        );
      }

      c.header('Access-Control-Allow-Origin', origin.data);
      c.header('Vary', 'Origin');
      await next();
    })
    .use('*', noQuery('Extension credentials and parameters must not be sent in URLs.'))
    .options('/:operation', (c) => {
      const method = isExtensionClientOperation(c.req.param('operation')) ? 'POST' : undefined;

      const requested = (c.req.header('access-control-request-headers') ?? '')
        .toLowerCase()
        .split(',')
        .map((header) => header.trim())
        .filter(Boolean);

      if (
        !method ||
        c.req.header('access-control-request-method') !== method ||
        requested.some((header) => !['authorization', 'content-type'].includes(header))
      ) {
        return c.json(
          { error: 'Unsupported extension request.' },
          EXTENSION_CLIENT_STATUS.forbidden,
        );
      }

      c.header('Access-Control-Allow-Methods', method);
      c.header('Access-Control-Allow-Headers', 'Authorization, Content-Type');

      return c.body(null, 204);
    })
    .use('*', inFlightLimit(32 + MAX_CONTROL_GRANTS, limited), admitted)
    .post(
      EXTENSION_CLIENT_OPERATIONS['redeem'].suffix,
      operationBody(EXTENSION_CLIENT_OPERATIONS.redeem),
      async (c) =>
        c.json(
          await service.pairings.redeem(c.req.valid('json').code, c.req.header('origin') ?? ''),
        ),
    )
    .post(
      EXTENSION_CLIENT_OPERATIONS['instances'].suffix,
      capability,
      operationBody(EXTENSION_CLIENT_OPERATIONS.instances),
      async (c) => c.json(await service.instances(c.var.authorized)),
    )
    .post(
      EXTENSION_CLIENT_OPERATIONS['disconnect'].suffix,
      capability,
      operationBody(EXTENSION_CLIENT_OPERATIONS.disconnect),
      async (c) => {
        if (!(await c.var.authorized())) {
          return c.json(
            { error: 'This pairing is no longer active.' },
            EXTENSION_CLIENT_STATUS.unpaired,
          );
        }

        await service.pairings.revoke(c.var.pairingId);

        return c.json({ revoked: true as const });
      },
    )
    .post(
      EXTENSION_CLIENT_OPERATIONS['control-grant'].suffix,
      capability,
      operationBody(EXTENSION_CLIENT_OPERATIONS['control-grant']),
      async (c) => {
        const id = c.var.pairingId;
        const origin = c.req.header('origin') ?? '';

        const result = await service.control.grant(id, c.req.valid('json'), () =>
          service.pairings.active(id, origin),
        );

        if (!(await c.var.authorized())) {
          service.control.revoke(id, result.grantId);

          return c.json(
            { error: 'This pairing is no longer active.' },
            EXTENSION_CLIENT_STATUS.unpaired,
          );
        }

        return c.json(result);
      },
    )
    .post(
      EXTENSION_CLIENT_OPERATIONS['control-poll'].suffix,
      capability,
      operationBody(EXTENSION_CLIENT_OPERATIONS['control-poll']),
      async (c) => {
        const { grantId, renew } = c.req.valid('json');

        return c.json(
          await service.control.poll(c.var.pairingId, grantId, { renew, held: c.req.raw.signal }),
        );
      },
    )
    .post(
      EXTENSION_CLIENT_OPERATIONS['control-result'].suffix,
      capability,
      operationBody(EXTENSION_CLIENT_OPERATIONS['control-result']),
      async (c) => c.json(await service.control.result(c.var.pairingId, c.req.valid('json'))),
    )
    .post(
      EXTENSION_CLIENT_OPERATIONS['control-revoke'].suffix,
      capability,
      operationBody(EXTENSION_CLIENT_OPERATIONS['control-revoke']),
      (c) => c.json(service.control.revoke(c.var.pairingId, c.req.valid('json').grantId)),
    )
    .post(
      EXTENSION_CLIENT_OPERATIONS['conversations'].suffix,
      capability,
      operationBody(EXTENSION_CLIENT_OPERATIONS.conversations),
      async (c) =>
        c.json(
          await service.conversations(
            c.req.valid('json').origin,
            c.var.authorized,
            c.req.raw.signal,
          ),
        ),
    )
    .post(
      EXTENSION_CLIENT_OPERATIONS['captures'].suffix,
      capability,
      operationBody(EXTENSION_CLIENT_OPERATIONS.captures),
      async (c) =>
        c.json(await service.capture(c.req.valid('json'), c.var.authorized, c.req.raw.signal)),
    )
    .all('*', (c) => c.json({ error: 'Unknown extension operation.' }, 404));
};

export const createExtensionOwnerRoutes = (service: BrowserExtensionService) =>
  new Hono<ApiEnv>()
    .basePath('/browser-extension')
    .use('*', noQuery('This operation takes no URL parameters.'))
    .get('/pairings', signedInAfter(signedOut), async (c) => c.json(await service.pairings.list()))
    .post(
      '/pairings',
      jsonBody(ExtensionPairingCreateSchema, { limit: 256 }),
      stillSignedIn(signedOut),
      signedInAfter(signedOut),
      async (c) => c.json(await service.pairings.create()),
    )
    .delete(
      '/pairings/:id',
      paramOf(z.object({ id: z.uuid() })),
      stillSignedIn(signedOut),
      async (c) => {
        await service.pairings.revoke(c.req.valid('param').id);

        return c.json({ revoked: true as const });
      },
    )
    .get(
      '/tabs/:key',
      paramOf(ExtensionControlLookupSchema),
      signedInAfter(signedOut),
      async (c) => {
        const { grants } = await service.control.list(c.req.valid('param').key, c.req.raw.signal);

        return c.json({
          tabs: grants.map(({ page }) => ({ sourceOrigin: page?.sourceOrigin ?? null })),
        });
      },
    )
    .post(
      '/receiver/register',
      jsonBody(ExtensionReceiverSchema, { limit: 1024 }),
      stillSignedIn(signedOut),
      (c) => {
        const receiver = c.req.valid('json');

        service.inbox.register(c.var.session.sessionId, receiver, c.var.authorized);

        return c.json(receiver);
      },
    )
    .post(
      '/receiver/poll',
      jsonBody(ExtensionReceiverPollSchema, { limit: 256 }),
      stillSignedIn(signedOut),
      signedInAfter(signedOut),
      async (c) =>
        c.json(await service.inbox.poll(c.var.session.sessionId, c.req.valid('json').receiverId)),
    )
    .post(
      '/receiver/ack',
      jsonBody(ExtensionAckSchema, { limit: 512 }),
      stillSignedIn(signedOut),
      async (c) => {
        await service.inbox.acknowledge(c.var.session.sessionId, c.req.valid('json'));

        return c.json({ acknowledged: true as const });
      },
    )
    .post(
      '/receiver/unregister',
      jsonBody(ExtensionReceiverPollSchema, { limit: 256 }),
      stillSignedIn(signedOut),
      (c) => {
        service.inbox.unregister(c.var.session.sessionId, c.req.valid('json').receiverId);

        return c.json({ acknowledged: true as const });
      },
    );

export type ExtensionOwnerApp = ReturnType<typeof createExtensionOwnerRoutes>;
