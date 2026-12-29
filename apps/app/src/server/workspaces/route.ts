import { RepositoryInputSchema } from '@visor/shared/chats/conversation';
import {
  PhoneInputSchema,
  runsOffHost,
  WorkspaceRuntimeInputSchema,
} from '@visor/shared/chats/ticket';
import { wantsImageRefs } from '@visor/shared/images/attachments';
import { RequestError } from '@visor/shared/responses';
import { isTaskKey } from '@visor/shared/tasks/local-tasks';
import { Hono } from 'hono';
import * as z from 'zod';

import { jsonBody, paramOf, stillSignedIn } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { TICKET } from '~/server/conversations/paths';
import type { Application } from '~/server/runtime/application.ts';

export const createWorkspaceRoutes = (app: Application['workspaces']) =>
  new Hono<ApiEnv>()
    .post(`${TICKET}/workspace-runtime`, jsonBody(WorkspaceRuntimeInputSchema), async (c) => {
      if (runsOffHost(c.req.valid('json').workspaceRuntime)) {
        throw new RequestError(
          'invalid-request',
          'A chat can’t move into a VM. Start a new one, and pick the VM there.',
        );
      }

      return c.json(
        await app.carryOnHere(
          c.req.param('key'),
          wantsImageRefs(c.req.raw.headers) ? { imageRefs: true } : undefined,
        ),
      );
    })
    .post(
      `${TICKET}/phone`,
      paramOf(z.object({ key: z.string().refine(isTaskKey) })),
      jsonBody(PhoneInputSchema, { limit: 1024, message: 'Choose a client service.' }),
      stillSignedIn('Sign in to open a client on your phone.'),
      async (c) =>
        c.json(
          await app.phone(
            c.req.valid('param').key,
            c.req.valid('json').service,
            c.req.raw.signal,
            wantsImageRefs(c.req.raw.headers) ? { imageRefs: true } : undefined,
          ),
        ),
    )
    .post(
      `${TICKET}/repository`,
      jsonBody(RepositoryInputSchema, { message: 'Choose a repository.' }),
      async (c) =>
        c.json(
          await app.setRepository(
            c.req.param('key'),
            c.req.valid('json'),
            wantsImageRefs(c.req.raw.headers) ? { imageRefs: true } : undefined,
          ),
        ),
    );
