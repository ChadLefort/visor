import { VM_ACTIONS, VmFolderSchema, VmRequests } from '@visor/shared/vms/vm-protocol';
import type { Vm, VmAction, VmBroughtBack, VmDesktop } from '@visor/shared/vms/vm-protocol';
import { Hono } from 'hono';
import * as z from 'zod';

import { jsonBody, paramOf, stillSignedIn } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { json } from '~/lib/http/response.server';

import type { actOnVm } from './vm-cli';

export type Vms = {
  list: () => Promise<Vm[]>;
  act: (action: VmAction, folder: string, confirmed?: boolean) => ReturnType<typeof actOnVm>;
  desktop: (folder: string) => Promise<VmDesktop>;
  bringBack: (folder: string) => Promise<VmBroughtBack>;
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
      '/desktop',
      jsonBody(VmFolderSchema, { message: "Name the VM's folder." }),
      signedIn,
      async (c) => c.json(await vms.desktop(c.req.valid('json').folder)),
    )
    .post(
      '/bring-back',
      jsonBody(VmFolderSchema, { message: "Name the VM's folder." }),
      signedIn,
      async (c) => c.json(await vms.bringBack(c.req.valid('json').folder)),
    )
    .post(
      '/:action',
      action,
      jsonBody(VmRequests.rebuild, { message: "Name the VM's folder." }),
      signedIn,
      async (c) => {
        const { folder, confirmed } = c.req.valid('json');

        return c.json(await vms.act(c.req.valid('param').action, folder, confirmed));
      },
    );

export type VmsApp = ReturnType<typeof createVmRoutes>;
