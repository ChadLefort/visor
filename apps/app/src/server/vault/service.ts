import type { VaultSettingsView, VaultStatus, VaultUpdate } from '@visor/shared/integrations/vault';

import type { Vault } from './bitwarden';
import { applyVaultUpdate, type VaultConfigStore } from './config';

type VaultServiceOptions = { config: VaultConfigStore; vault: Vault };

// Each check runs the CLI several times, so Connectors shows the last one and refreshes it behind.
const STALE_AFTER = 5 * 60_000;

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

    return {
      ...(saved.url ? { url: saved.url } : {}),
      ...(saved.clientId ? { clientId: saved.clientId } : {}),
      ...(saved.collection ? { collection: saved.collection } : {}),
      secretSet: Boolean(saved.clientSecret),
      passwordSet: Boolean(saved.password),
      ...(saved.url && status ? { status } : {}),
    };
  };

  return {
    start: check,
    settings: async () => {
      if (!checkedAt) await check();
      else if (Date.now() - checkedAt > STALE_AFTER) void check();

      return view();
    },
    /** Signs in again with the new settings and waits for the result, so the owner sees it. */
    save: async (input: VaultUpdate) => {
      await config.write(applyVaultUpdate(await config.read(), input));
      await vault.reset();
      await checking;
      await check();

      return view();
    },
  };
};
