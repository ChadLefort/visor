import type { CliCapabilities, CliCapability } from '@visor/shared/cli-capabilities';
import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';
import type { CliInUse } from '~/server/cli/executable';

/**
 * What the app's tools offer the views: gh, what visor can do, and the machine's sandbox. `visor`
 * says which visor Visor runs and what it answered, for Settings.
 */
export type InstalledTools = {
  gh: boolean;
  cli: CliCapability[];
  sandbox: boolean;
  visor: { inUse: CliInUse; capabilities: CliCapabilities };
};

/** Which CLIs and machine features the views need, apart from what any one view serves. */
export const createInstalledToolsRoutes = (installedTools: () => Promise<InstalledTools>) =>
  new Hono<ApiEnv>().get('/tools', async (c) => c.json(await installedTools()));

export type InstalledToolsApp = ReturnType<typeof createInstalledToolsRoutes>;
