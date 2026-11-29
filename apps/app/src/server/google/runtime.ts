import type { GoogleUpdate } from '@visor/shared/integrations/google';

import type { SecretRows } from '~/server/database/secret-rows';
import { createGoogleAccount } from '~/server/google/account';
import type { GoogleAccount } from '~/server/google/account';
import { createGoogleCalendar } from '~/server/google/calendar';
import { createGoogleConfigStore } from '~/server/google/config';
import type { GoogleConfigStore } from '~/server/google/config';
import { createGwsRunner } from '~/server/google/gws';
import { createGoogleService } from '~/server/google/service';
import type { ApplicationOptions } from '~/server/runtime/options';

export const createGoogleServices = (secrets: SecretRows, options: ApplicationOptions) => {
  const googleConfig = createGoogleConfigStore(secrets('google'));

  const google = createGoogleAccount({
    credentials: googleConfig.read,
    ...(options.googleFetch ? { fetch: options.googleFetch } : {}),
  });

  const gws = options.gws ?? createGwsRunner({ account: google });

  return { googleConfig, google, gws, googleCalendar: createGoogleCalendar(gws) };
};

export const openGoogle = (
  config: GoogleConfigStore,
  account: GoogleAccount,
  changed: () => void,
) => {
  const service = createGoogleService({ config, account });

  return {
    ...service,
    save: async (input: GoogleUpdate) => {
      const view = await service.save(input);

      changed();

      return view;
    },
  };
};
