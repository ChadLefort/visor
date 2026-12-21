import { VmCreateSchema } from '@visor/shared/vms/vm-protocol';
import type { Vm } from '@visor/shared/vms/vm-protocol';
import { Hono } from 'hono';
import type * as zm from 'zod/mini';

import { jsonBody, stillSignedIn } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

export type Vms = {
  list: () => Promise<Vm[]>;
  create: (input: zm.infer<typeof VmCreateSchema>) => Promise<Vm>;
};

const signedIn = stillSignedIn('Sign in to manage VMs.');

export const createVmRoutes = (vms: Vms) =>
  new Hono<ApiEnv>()
    .basePath('/vms')
    .get('/', signedIn, async (c) => c.json(await vms.list()))
    .post(
      '/',
      jsonBody(VmCreateSchema, {
        message: 'Name the VM with lowercase letters, digits and dashes.',
      }),
      signedIn,
      async (c) => c.json(await vms.create(c.req.valid('json')), 201),
    );

export type VmsApp = ReturnType<typeof createVmRoutes>;
