import { hashKey } from '@/server/auth/key-hash';
import { createMemorySecretRows } from '@/server/database/secret-rows';
import { createSerial } from '@/server/runtime/serialize';

import { newKey } from './config';
import type { LinkState } from './trade';

export const LOCAL = 'https://local.example';
export const REMOTE = 'https://remote.example';

/** This instance linked with one other, whose calls go to a fake `fetch` the test answers. */
export const linkedState = (
  answer: () => Response = () => Response.json({ conversations: [], receivers: [] }),
) => {
  const key = newKey();
  const remoteKey = newKey();
  const requests: { url: string; init?: RequestInit }[] = [];
  const response = { value: answer, before: () => {} };

  const fakeFetch: typeof fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ url: String(input), init });
      response.before();

      return response.value();
    },
    { preconnect: fetch.preconnect },
  );

  const state: LinkState = {
    now: Date.now,
    rejected: new Map(),
    serial: createSerial(),
    options: {
      row: createMemorySecretRows()('link'),
      fields: {},
      own: async () => ({ name: 'Local' }),
      setInstances: async () => {},
      fetch: fakeFetch,
    },
    config: {
      self: LOCAL,
      key,
      shared: {},
      invites: [],
      group: {
        master: LOCAL,
        at: 1,
        members: [
          { name: 'Local', url: LOCAL, keyHash: hashKey(key) },
          { name: 'Remote', url: REMOTE, keyHash: hashKey(remoteKey) },
        ],
      },
    },
  };

  return { state, requests, response, key };
};
