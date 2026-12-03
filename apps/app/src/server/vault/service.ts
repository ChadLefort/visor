import { connected, failing, NOT_SET_UP } from '@visor/shared/integrations/connection';
import type { VaultSettingsView, VaultStatus, VaultUpdate } from '@visor/shared/integrations/vault';

import type { Vault } from './bitwarden';
import { applyVaultUpdate } from './config';
import type { VaultConfigStore } from './config';

type VaultServiceOptions = { config: VaultConfigStore; vault: Vault };

// Each check runs the CLI several times, so Connectors shows the last one and refreshes it behind.
const STALE_AFTER = 5 * 60_000;

const connectionOf = (view: Omit<VaultSettingsView, 'connection' | 'facts'>) => {
  if (!view.status || !view.clientId || !view.secretSet || !view.passwordSet) return NOT_SET_UP;

  return view.status.connected
    ? connected(`Signed in as ${view.status.account ?? 'the agent'}`)
    : failing("Can't unlock it");
};

const logins = (status: VaultStatus | undefined) =>
  status?.logins === undefined
    ? []
    : [`${status.logins} ${status.logins === 1 ? 'login' : 'logins'}`];

export const createVaultService = ({ config, vault }: VaultServiceOptions) => {
  let status: VaultStatus | undefined;
  let checkedAt = 0;
  let checking: Promise<void> | undefined;

  const check = () =>
    (checking ??= vault
      .check()
      .then((next) => {
        status = next;
        checkedAt = Date.now();
      })
      .finally(() => {
        checking = undefined;
      }));

  const view = async (): Promise<VaultSettingsView> => {
    const saved = await config.read();

    const view = {
      ...(saved.url ? { url: saved.url } : {}),
      ...(saved.clientId ? { clientId: saved.clientId } : {}),
      ...(saved.collection ? { collection: saved.collection } : {}),
      secretSet: Boolean(saved.clientSecret),
      passwordSet: Boolean(saved.password),
      ...(saved.url && status ? { status } : {}),
    };

    return { ...view, connection: connectionOf(view), facts: logins(view.status) };
  };

  return {
    start: check,
    settings: async () => {
      if (!checkedAt) await check();
      else if (Date.now() - checkedAt > STALE_AFTER) void check();

      return view();
    },
    save: async (input: VaultUpdate) => {
      await config.write(applyVaultUpdate(await config.read(), input));
      await vault.reset();
      await checking;
      await check();

      return view();
    },
  };
};
