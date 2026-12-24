import * as z from 'zod/mini';

import { ConnectionSchema } from './connection';

/** Homepage's widget reads Visor's numbers here, with its key instead of a session. */
export const HOMEPAGE_STATUS_PATH = '/api/homepage/status';

export const HOMEPAGE_KEY_ABOUT =
  "It's shown once. Homepage sends it as a bearer token; keep it in Homepage's environment, like HOMEPAGE_VAR_VISOR_KEY.";

export type HomepageStatus = {
  working: number;
  needsYou: number;
  tickets: number;
  chatsToday: number;
};

export const HomepageSettingsViewSchema = z.object({
  keySet: z.boolean(),
  connection: ConnectionSchema,
});

export type HomepageSettingsView = z.infer<typeof HomepageSettingsViewSchema>;
