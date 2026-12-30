import { afterEach, beforeEach, expect, test, vi } from 'bun:test';

import { BackendStatusSchema, LINK_BACKEND_PATH } from '@visor/shared/link/link';

import { answerAsMachines, PEER } from './linked';

beforeEach(() => vi.useFakeTimers());

afterEach(() => vi.useRealTimers());

const glados = () => {
  const demoFetch = answerAsMachines('http://127.0.0.1:1');

  return (body: { action: string; bootId?: string }) =>
    demoFetch(`${PEER.url}${LINK_BACKEND_PATH}`, { method: 'POST', body: JSON.stringify(body) });
};

const statusOf = async (response: Response) => BackendStatusSchema.parse(await response.json());

test('GLaDOS restarts on request and answers from a new boot a moment later', async () => {
  const ask = glados();
  const before = await statusOf(await ask({ action: 'status' }));

  expect(before).toEqual({
    bootId: expect.any(String),
    available: true,
    restarting: false,
    update: { state: 'by-hand' },
  });

  const restart = await ask({ action: 'restart', bootId: before.bootId });

  expect(await statusOf(restart)).toMatchObject({ bootId: before.bootId, restarting: true });
  expect((await statusOf(await ask({ action: 'status' }))).restarting).toBe(true);

  vi.advanceTimersByTime(3000);

  const after = await statusOf(await ask({ action: 'status' }));

  expect(after.restarting).toBe(false);
  expect(after.bootId).not.toBe(before.bootId);
});

test('GLaDOS refuses a restart named for a boot it has moved past', async () => {
  const ask = glados();

  expect((await ask({ action: 'restart', bootId: 'stale' })).status).toBe(400);
  expect((await statusOf(await ask({ action: 'status' }))).restarting).toBe(false);
});
