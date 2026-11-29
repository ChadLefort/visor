import { afterEach, expect, it } from 'bun:test';

import { createPiFork, piForkDownloadPath, readPiForkCommand, readPiForkPreparation } from './api';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

const fork = {
  id: 'a'.repeat(64),
  ticketKey: 'PROJ-42',
  checkpointId: 'checkpoint',
  createdAt: '2026-01-01T00:00:00.000Z',
  contextScope: 'main-current-context' as const,
  messageCount: 234,
  sha256: 'b'.repeat(64),
  bytes: 9000,
};

it('uses only the authenticated same-origin prepare, export, download and command endpoints', async () => {
  const calls: { path: string; init?: RequestInit }[] = [];

  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    calls.push({ path, init });

    return Response.json(
      path.endsWith('/command')
        ? {
            forkId: fork.id,
            cwd: '/private/context',
            command: "cd '/private/context' && pi --session '/private/resume.jsonl'",
            contextOnly: true,
          }
        : init?.method === 'POST'
          ? fork
          : { checkpointId: 'checkpoint' },
    );
  }, originalFetch);
  expect(await readPiForkPreparation('PROJ-42')).toEqual({ checkpointId: 'checkpoint' });
  expect(
    await createPiFork('PROJ-42', { requestId: 'request', checkpointId: 'checkpoint' }),
  ).toEqual(fork);
  expect((await readPiForkCommand('PROJ-42', fork.id)).contextOnly).toBe(true);
  expect(calls.map(({ path }) => path)).toEqual([
    '/api/tickets/PROJ-42/pi-fork',
    '/api/tickets/PROJ-42/pi-fork',
    `/api/tickets/PROJ-42/pi-fork/${fork.id}/command`,
  ]);

  const createBody = calls[1]?.init?.body;

  expect(JSON.parse(typeof createBody === 'string' ? createBody : '')).toEqual({
    requestId: 'request',
    checkpointId: 'checkpoint',
  });
  expect(piForkDownloadPath('PROJ-42', fork.id)).toBe(
    `/api/tickets/PROJ-42/pi-fork/${fork.id}/session.jsonl`,
  );
});

it('preserves typed stale results and authenticated error responses', async () => {
  const stale = {
    kind: 'rejected' as const,
    code: 'STALE_CHECKPOINT' as const,
    requestId: 'old',
    checkpointId: 'old-checkpoint',
  };

  globalThis.fetch = Object.assign(async () => Response.json(stale), originalFetch);
  expect(
    await createPiFork('PROJ-42', { requestId: 'old', checkpointId: 'old-checkpoint' }),
  ).toEqual(stale);
  globalThis.fetch = Object.assign(
    async () => Response.json({ error: 'Sign in required' }, { status: 401 }),
    originalFetch,
  );
  await expect(readPiForkPreparation('PROJ-42')).rejects.toThrow('Sign in required');
});
