import { expect, mock, test } from 'bun:test';

import type { VaultStatus } from '@visor/shared/integrations/vault';

import { createMemorySecretRows } from '~/server/database/secret-rows';

import type { Vault } from './bitwarden';
import { createVaultConfigStore } from './config';
import { createVaultService } from './service';

const fixture = async () => {
  const config = createVaultConfigStore(createMemorySecretRows()('vault'));

  await config.write({ url: 'https://vault.example.com' });

  const check = mock<Vault['check']>(async () => ({ connected: true, logins: 2 }));
  const reset = mock(async () => {});

  const vault: Vault = {
    check,
    reset,
    logins: async () => [],
    secret: async () => '',
    saveLogin: async () => ({ id: 'fixture', password: 'fixture' }),
  };

  return { service: createVaultService({ config, vault }), config, check, reset };
};

test.each([false, true])(
  'concurrent vault checks share work and can retry, failed=%s',
  async (failed) => {
    const { service, check } = await fixture();
    const pending = Promise.withResolvers<VaultStatus>();

    check.mockImplementationOnce(() => pending.promise);

    const first = service.start();
    const second = service.start();

    expect(check).toHaveBeenCalledTimes(1);

    if (failed) {
      pending.reject(new Error('offline'));
      await expect(first).rejects.toThrow('offline');
      await expect(second).rejects.toThrow('offline');
    } else {
      pending.resolve({ connected: true, logins: 1 });
      await Promise.all([first, second]);
      expect((await service.settings()).status).toEqual({ connected: true, logins: 1 });
      expect(check).toHaveBeenCalledTimes(1);
    }

    await service.start();
    expect(check).toHaveBeenCalledTimes(2);
    expect((await service.settings()).status).toEqual({ connected: true, logins: 2 });
  },
);

test('saving waits for an existing check, then checks the new settings before returning', async () => {
  const { service, config, check, reset } = await fixture();
  const pending = Promise.withResolvers<VaultStatus>();
  const resetting = Promise.withResolvers<void>();

  check.mockImplementationOnce(() => pending.promise);
  reset.mockImplementationOnce(async () => resetting.resolve());

  const first = service.start();
  const saving = service.save({ url: 'https://new.example.com' });

  await resetting.promise;
  expect(check).toHaveBeenCalledTimes(1);
  expect((await config.read()).url).toBe('https://new.example.com');
  pending.resolve({ connected: false });
  await first;

  expect(await saving).toMatchObject({
    url: 'https://new.example.com',
    status: { connected: true, logins: 2 },
  });
  expect(check).toHaveBeenCalledTimes(2);
});
