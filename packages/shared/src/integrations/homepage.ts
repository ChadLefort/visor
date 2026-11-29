import * as z from 'zod/mini';

/** Homepage's widget reads Visor's numbers here, with its key instead of a session. */
export const HOMEPAGE_STATUS_PATH = '/api/homepage/status';

export type HomepageStatus = {
  working: number;
  needsYou: number;
  tickets: number;
  chatsToday: number;
};

export const HomepageSettingsViewSchema = z.object({ keySet: z.boolean() });

export type HomepageSettingsView = z.infer<typeof HomepageSettingsViewSchema>;
