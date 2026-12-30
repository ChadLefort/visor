import type {
  GoogleSettingsView,
  GoogleStatus,
  GoogleUpdate,
} from '@visor/shared/integrations/google';

import { connected, failing, NOT_SET_UP } from '~/server/connectors/connection';

import type { GoogleAccount } from './account';
import { applyGoogleUpdate } from './config';
import type { GoogleConfigStore } from './config';

type GoogleServiceOptions = {
  config: GoogleConfigStore;
  account: GoogleAccount;
  changed: () => void;
};

const connection = (status: GoogleStatus | undefined) => {
  if (!status) return NOT_SET_UP;

  return status.connected
    ? connected(`Signed in as ${status.account ?? 'the agent'}`, status.account)
    : failing("Can't sign in");
};

const services = (status: GoogleStatus | undefined) => {
  const named = new Set((status?.scopes ?? []).map((scope) => scope.split('.')[0]));

  return named.size ? [[...named].join(', ')] : [];
};

const settingsView = async ({
  config,
  account,
}: GoogleServiceOptions): Promise<GoogleSettingsView> => {
  const [credentials, status] = await Promise.all([config.read(), account.check()]);

  return {
    credentialsSet: Boolean(credentials),
    ...(status ? { status } : {}),
    connection: connection(status),
    facts: services(status),
  };
};

export const createGoogleService = (options: GoogleServiceOptions) => ({
  settings: () => settingsView(options),
  save: async (input: GoogleUpdate) => {
    await options.config.write(applyGoogleUpdate(input));
    options.account.reset();
    options.changed();

    return settingsView(options);
  },
});
