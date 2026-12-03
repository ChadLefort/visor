import type { CliCapabilities, CliCapability } from '@visor/shared/cli/cli-capabilities';
import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';
import type { CliInUse } from '~/server/cli/executable';

export type InstalledTools = {
  gh: boolean;
  cli: CliCapability[];
  sandbox: boolean;
  visor: { inUse: CliInUse; capabilities: CliCapabilities };
};

export const createInstalledToolsRoutes = (installedTools: () => Promise<InstalledTools>) =>
  new Hono<ApiEnv>().get('/tools', async (c) => c.json(await installedTools()));

export type InstalledToolsApp = ReturnType<typeof createInstalledToolsRoutes>;
