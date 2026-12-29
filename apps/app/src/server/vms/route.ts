import { FileInVmSchema, VmProjectSchema } from '@visor/shared/projects/project-files';
import { VM_ACTIONS, VmFolderSchema, VmRequests } from '@visor/shared/vms/vm-protocol';
import type {
  Vm,
  VmAction,
  VmBroughtBack,
  VmDesktop,
  VmHostPort,
} from '@visor/shared/vms/vm-protocol';
import { Hono } from 'hono';
import * as z from 'zod';

import { jsonBody, paramOf, queryOf, stillSignedIn } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { json } from '~/lib/http/response.server';
import type { ProjectFiles } from '~/server/project-files/giving';

import type { actOnVm } from './vm-cli';

export type Vms = {
  list: () => Promise<Vm[]>;
  act: (action: VmAction, folder: string, confirmed?: boolean) => ReturnType<typeof actOnVm>;
  desktop: (folder: string) => Promise<VmDesktop>;
  blocked: (folder: string) => Promise<VmHostPort[]>;
  allow: (folder: string, host: VmHostPort) => Promise<VmHostPort[]>;
  files: Pick<ProjectFiles, 'read' | 'both' | 'keepFromVm' | 'keepMine'>;
  codeFiles: (key: string) => Promise<string[]>;
  bringBack: (folder: string) => Promise<VmBroughtBack>;
};

const ProjectFileInVmSchema = z.object({ ...VmProjectSchema.shape, ...FileInVmSchema.shape });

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
    .get('/blocked', queryOf(VmFolderSchema), signedIn, async (c) =>
      c.json({ hosts: await vms.blocked(c.req.valid('query').folder) }),
    )
    .post(
      '/allow',
      jsonBody(VmRequests.allow, { message: 'Name the VM and one host with its port.' }),
      signedIn,
      async (c) => {
        const { folder, host, port } = c.req.valid('json');

        return c.json({ hosts: await vms.allow(folder, { host, port }) });
      },
    )
    .get('/files', queryOf(VmProjectSchema), signedIn, (c) => {
      const { folder, project } = c.req.valid('query');

      return c.json(vms.files.read(folder, project));
    })
    .get('/files/both', queryOf(ProjectFileInVmSchema), signedIn, async (c) => {
      const { folder, project, ...file } = c.req.valid('query');

      return c.json(await vms.files.both(folder, project, file));
    })
    .post('/files/use-vms', jsonBody(ProjectFileInVmSchema), signedIn, async (c) => {
      const { folder, project, ...file } = c.req.valid('json');

      return c.json(await vms.files.keepFromVm(folder, project, file));
    })
    .post('/files/use-mine', jsonBody(ProjectFileInVmSchema), signedIn, async (c) => {
      const { folder, project, ...file } = c.req.valid('json');

      return c.json(await vms.files.keepMine(folder, project, file));
    })
    .get('/code-files', queryOf(z.object({ key: z.string() })), signedIn, async (c) =>
      c.json({ files: await vms.codeFiles(c.req.valid('query').key) }),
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
