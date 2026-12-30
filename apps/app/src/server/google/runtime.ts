import type { SecretRows } from '~/server/database/secret-rows';
import { createGoogleAccount } from '~/server/google/account';
import { createGoogleCalendar } from '~/server/google/calendar';
import { createGoogleConfigStore } from '~/server/google/config';
import { createGwsRunner } from '~/server/google/gws';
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
