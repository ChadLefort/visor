import { expect, test } from 'bun:test';

import { MERMAID_SCRIPT_PATH } from '@visor/shared/chats/artifacts';

import { LOCAL_LAUNCH_PATH } from '~/server/auth/launch/local-launch-route';

import { devRequestGate } from './dev-request-gate';

const ORIGIN = 'http://127.0.0.1:5173';

const pass = (url: string, headers: Record<string, string>) =>
  new Promise<{ passed: boolean; status?: number }>((resolve) => {
    const response = {
      statusCode: 200,
      setHeader: () => response,
      end: () => resolve({ passed: false, status: response.statusCode }),
    };

    devRequestGate({ origin: ORIGIN })({ url, method: 'GET', headers }, response, () =>
      resolve({ passed: true }),
    );
  });

const crossSite = { host: '127.0.0.1:5173', 'sec-fetch-site': 'cross-site' };

test("a diagram's opaque origin reaches the API for Mermaid, which checks the request itself", async () => {
  expect(await pass(MERMAID_SCRIPT_PATH, crossSite)).toEqual({ passed: true });
  expect(await pass(LOCAL_LAUNCH_PATH, crossSite)).toEqual({ passed: true });
});

test('another site still cannot load pages or modules from the dev server', async () => {
  expect(await pass('/src/main.tsx', crossSite)).toEqual({ passed: false, status: 403 });
  expect(await pass('/', { host: 'evil.test' })).toEqual({ passed: false, status: 403 });
  expect(await pass('/', { host: '127.0.0.1:5173', 'sec-fetch-site': 'same-origin' })).toEqual({
    passed: true,
  });
});
