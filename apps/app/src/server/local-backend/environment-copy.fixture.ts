import { readEnvironmentCopy } from './environment-copy';
import type { SecretStore } from './environment-copy';

/**
 * An in-memory stand-in for the Keychain item, so no test opens the Keychain. `failure` makes every
 * call refuse with that code, and `hold` keeps reads waiting until `release`.
 */
export const memoryStore = (failure?: string) => {
  let value: string | null = null;
  let writes = 0;
  let held: Promise<void> | undefined;
  let release = () => {};

  const fail = () => {
    if (failure) {
      throw Object.assign(new Error('Keychain says no: secret-in-message'), { code: failure });
    }
  };

  const store: SecretStore = {
    get: async () => {
      await held;
      fail();

      return value;
    },
    set: async (next) => {
      fail();
      writes += 1;
      value = next;
    },
  };

  return {
    store,
    raw: () => value,
    forgotten: async () =>
      value !== null &&
      (await readEnvironmentCopy(store, { home: '', values: {} })).result === undefined,
    put: (next: string | null) => (value = next),
    writes: () => writes,
    hold: () => {
      held = new Promise((resolve) => {
        release = resolve;
      });
    },
    release: () => {
      held = undefined;
      release();
    },
  };
};
