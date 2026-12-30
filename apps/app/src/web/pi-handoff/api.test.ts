import { afterEach, expect, it } from 'bun:test';

import { createPiFork, piForkDownloadPath } from './api';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

const fork = {
  id: 'a'.repeat(64),
  messageCount: 234,
  command: "cd '/private/context' && pi --session '/private/resume.jsonl'",
};

it('makes and downloads a session on this origin', async () => {
  const calls: unknown[] = [];

  globalThis.fetch = Object.assign(async (path: RequestInfo | URL, init?: RequestInit) => {
    calls.push([path, init?.method]);

    return Response.json(fork);
  }, originalFetch);

  expect(await createPiFork('PROJ-42')).toEqual(fork);
  expect(calls).toEqual([['/api/tickets/PROJ-42/pi-fork', 'POST']]);
  expect(piForkDownloadPath('PROJ-42', fork.id)).toBe(
    `/api/tickets/PROJ-42/pi-fork/${fork.id}/session.jsonl`,
  );
});

it('passes on why the server refused', async () => {
  globalThis.fetch = Object.assign(
    async () => Response.json({ error: 'Sign in required' }, { status: 401 }),
    originalFetch,
  );
  await expect(createPiFork('PROJ-42')).rejects.toThrow('Sign in required');
});
