import { expect, test } from 'bun:test';

import { LINK_INSTANCE_HEADER } from '@visor/shared/link';

import { call, callToFile, type LinkOptions, type LinkState } from './trade';

// An unlinked state whose calls all get `status` back with a plain error.
const answering = (status: number): LinkState => ({
  options: {
    fetch: (async () => Response.json({ error: `Status ${status}.` }, { status })) as unknown,
  } as LinkOptions,
  now: Date.now,
  rejected: new Map(),
  running: Promise.resolve(),
});

const refusal = (status: number) =>
  callToFile(answering(status), 'https://mac.example.test', '/api/x', {}, '/nonexistent/file', {
    limit: 1024,
    timeoutMs: 1000,
  }).catch((error: unknown) => error);

test("a file refused for itself is final; a sign-in turned away while relinking isn't", async () => {
  for (const status of [404, 409, 413])
    expect(await refusal(status)).toMatchObject({ code: 'invalid-request' });

  for (const status of [400, 401, 403, 429, 500, 503])
    expect(await refusal(status)).toMatchObject({ code: 'unavailable' });
});

test('signed calls send the link key and never follow a redirect; joining sends no key', async () => {
  const sent: RequestInit[] = [];

  const state: LinkState = {
    ...answering(204),
    options: {
      fetch: (async (_url: string, init: RequestInit) => {
        sent.push(init);

        return new Response(null, { status: 204 });
      }) as unknown,
    } as LinkOptions,
    config: {
      self: 'https://imac.example.test',
      key: 'k'.repeat(43),
      group: { master: 'https://imac.example.test', members: [], at: 1 },
      shared: {},
      invites: [],
    },
  };

  const signed = {
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${'k'.repeat(43)}`,
      [LINK_INSTANCE_HEADER]: 'https://imac.example.test',
    },
  };

  await call(state, 'https://mac.example.test', '/api/x', {});
  await callToFile(state, 'https://mac.example.test', '/api/x', {}, '/nonexistent/file', {
    limit: 1024,
    timeoutMs: 1000,
  });
  await call(state, 'https://mac.example.test', '/api/x', {}, { signed: false });

  expect(sent[0]).toMatchObject(signed);
  expect(sent[1]).toMatchObject(signed);
  expect(sent[2]?.headers).toEqual({ 'Content-Type': 'application/json' });
  expect(sent[2]?.redirect).toBeUndefined();
});

test('pinned authorities count only for .local names', async () => {
  const { pinnedTls } = await import('./trade');
  const { createAuthority } = await import('@/server/local-backend/sharing/authority');
  const ca = createAuthority('Visor on Cake').certificate;

  const state = {
    config: {
      self: 'https://visor-m3.local:3141',
      key: `pil_${'a'.repeat(43)}`,
      group: { master: 'https://visor-m3.local:3141', members: [], at: 0 },
      shared: {},
      invites: [],
      cas: [ca],
    },
  } as never;

  expect(pinnedTls(state, 'https://visor-cake.local:3141')).toMatchObject({
    tls: { ca: expect.arrayContaining([ca]) },
  });
  expect(pinnedTls(state, 'https://visor.example.com')).toEqual({});
});
