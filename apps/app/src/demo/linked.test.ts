import { afterEach, beforeEach, expect, test, vi } from 'bun:test';

import { LINK_BACKEND_PATH } from '@visor/shared/link/link';
import type { BackendStatus } from '@visor/shared/link/link';

import { answerAsGlados, PEER } from './linked';

beforeEach(() => vi.useFakeTimers());

afterEach(() => vi.useRealTimers());

const glados = () => {
  const demoFetch = answerAsGlados('http://127.0.0.1:1');

  return async (body: { action: string; bootId?: string }) => {
    const response = await demoFetch(`${PEER.url}${LINK_BACKEND_PATH}`, {
      method: 'POST',
      body: JSON.stringify(body),
    });

    return { status: response.status, body: (await response.json()) as BackendStatus };
  };
};

test('GLaDOS restarts on request and answers from a new boot a moment later', async () => {
  const ask = glados();
  const before = (await ask({ action: 'status' })).body;

  expect(before).toEqual({ bootId: expect.any(String), available: true, restarting: false });

  const restart = await ask({ action: 'restart', bootId: before.bootId });

  expect(restart.body).toMatchObject({ bootId: before.bootId, restarting: true });
  expect((await ask({ action: 'status' })).body.restarting).toBe(true);

  vi.advanceTimersByTime(3000);

  const after = (await ask({ action: 'status' })).body;

  expect(after.restarting).toBe(false);
  expect(after.bootId).not.toBe(before.bootId);
});

test('GLaDOS refuses a restart named for a boot it has moved past', async () => {
  const ask = glados();

  expect((await ask({ action: 'restart', bootId: 'stale' })).status).toBe(400);
  expect((await ask({ action: 'status' })).body.restarting).toBe(false);
});
