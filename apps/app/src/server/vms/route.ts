import {
  ProjectVmSchema,
  VM_ACTIONS,
  VmCreateSchema,
  VmFolderSchema,
} from '@visor/shared/vms/vm-protocol';
import type { Vm, VmAction, VmDesktop } from '@visor/shared/vms/vm-protocol';
import { Hono } from 'hono';
import * as z from 'zod';
import type * as zm from 'zod/mini';

import { jsonBody, paramOf, stillSignedIn } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { json } from '~/lib/http/response.server';

import type { actOnVm } from './vm-cli';

export type Vms = {
  list: () => Promise<Vm[]>;
  create: (input: zm.infer<typeof VmCreateSchema>) => Promise<Vm>;
  createForProject: (input: zm.infer<typeof ProjectVmSchema>) => Promise<Vm>;
  act: (action: VmAction, folder: string) => ReturnType<typeof actOnVm>;
  desktop: (folder: string) => Promise<VmDesktop>;
};

const signedIn = stillSignedIn('Sign in to manage VMs.');

const action = paramOf(z.object({ action: z.enum(VM_ACTIONS) }), () =>
  json(404, { error: 'VM endpoint not found.' }),
);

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
    )
    .post(
      '/project',
      jsonBody(ProjectVmSchema, { message: 'Name the project to make a VM for.' }),
      signedIn,
      async (c) => c.json(await vms.createForProject(c.req.valid('json')), 201),
    )
    .post(
      '/desktop',
      jsonBody(VmFolderSchema, { message: "Name the VM's folder." }),
      signedIn,
      async (c) => c.json(await vms.desktop(c.req.valid('json').folder)),
    )
    .post(
      '/:action',
      action,
      jsonBody(VmFolderSchema, { message: "Name the VM's folder." }),
      signedIn,
      async (c) => c.json(await vms.act(c.req.valid('param').action, c.req.valid('json').folder)),
    );

export type VmsApp = ReturnType<typeof createVmRoutes>;
