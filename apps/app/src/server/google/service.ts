import type { GoogleSettingsView, GoogleUpdate } from '@visor/shared/integrations/google';

import type { GoogleAccount } from './account';
import { applyGoogleUpdate } from './config';
import type { GoogleConfigStore } from './config';

type GoogleServiceOptions = { config: GoogleConfigStore; account: GoogleAccount };

const settingsView = async ({
  config,
  account,
}: GoogleServiceOptions): Promise<GoogleSettingsView> => {
  const [credentials, status] = await Promise.all([config.read(), account.check()]);

  return { credentialsSet: Boolean(credentials), ...(status ? { status } : {}) };
};

export const createGoogleService = (options: GoogleServiceOptions) => ({
  settings: () => settingsView(options),
  save: async (input: GoogleUpdate) => {
    await options.config.write(applyGoogleUpdate(input));
    options.account.reset();

    return settingsView(options);
  },
});
