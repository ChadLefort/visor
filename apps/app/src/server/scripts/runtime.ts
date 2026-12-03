import { profileDirectories } from '~/server/database/profile-paths';
import type { GoogleAccount } from '~/server/google/account';
import type { GoogleConfigStore } from '~/server/google/config';
import type { HomeAssistantConfigStore } from '~/server/home-assistant/config';

import { createScripts } from './scripts';

// The owner's scripts live beside the database too, and reach Home Assistant and the agent's
// Google account through Connectors. A lapsed Google login leaves the token out instead of
// stopping scripts that don't need it.
export const createProfileScripts = (
  directory: string,
  homeConfig: HomeAssistantConfigStore,
  googleConfig: GoogleConfigStore,
  google: GoogleAccount,
) => {
  return createScripts({
    folder: profileDirectories(directory).scripts,
    env: async (): Promise<Record<string, string>> => {
      const [{ url, token }, googleToken] = await Promise.all([
        homeConfig.read(),
        googleConfig
          .read()
          .then((login) => (login ? google.token() : undefined))
          .catch(() => undefined),
      ]);

      return {
        ...(url && token ? { HASS_URL: url, HASS_TOKEN: token } : {}),
        ...(googleToken ? { GOOGLE_WORKSPACE_CLI_TOKEN: googleToken } : {}),
      };
    },
  });
};
