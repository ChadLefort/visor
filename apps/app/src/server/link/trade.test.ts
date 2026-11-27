import { expect, test } from 'bun:test';

import { LINK_INSTANCE_HEADER } from '@visor/shared/link';

import { createSerial } from '@/server/runtime/serialize';
import { createAuthority } from '@/server/sharing/authority';

import { call, callToFile, type LinkOptions, type LinkState, pinnedTls } from './trade';

// An unlinked state whose calls all get `status` back with a plain error.
const answering = (status: number): LinkState => ({
  options: {
    fetch: (async () => Response.json({ error: `Status ${status}.` }, { status })) as unknown,
  } as LinkOptions,
  now: Date.now,
  rejected: new Map(),
  serial: createSerial(),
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

// A state whose calls get `reply` back, or fail as `reply` throws.
const replying = (reply: () => Response): LinkState => ({
  ...answering(200),
  options: { fetch: (async () => reply()) as unknown } as LinkOptions,
});

const failure = (reply: () => Response) =>
  call(replying(reply), 'https://mac.example.test', '/api/link/peer/new', {}).catch(
    (error: unknown) => (error as Error).message,
  );

test('an older Visor that lacks a request says to update it, as a certificate problem says so', async () => {
  const older =
    "mac.example.test doesn't know this request, so it may run an older Visor. Update it.";

  expect(
    await failure(() => Response.json({ error: 'Endpoint not found.' }, { status: 404 })),
  ).toBe(older);
  expect(await failure(() => new Response('Not found', { status: 404 }))).toBe(older);
  expect(
    await failure(() => Response.json({ error: 'Sign in to control agents.' }, { status: 401 })),
  ).toBe(older);
  expect(await failure(() => new Response('LAN sharing request rejected.', { status: 403 }))).toBe(
    older,
  );

  // Its own refusals stay as they are.
  expect(
    await failure(() => Response.json({ error: 'Unknown linked instance.' }, { status: 401 })),
  ).toBe('Unknown linked instance.');
  expect(
    await failure(() => Response.json({ error: 'That chat isn’t shown.' }, { status: 404 })),
  ).toBe('That chat isn’t shown.');

  expect(
    await failure(() => {
      throw Object.assign(new Error('unable to verify the first certificate'), {
        code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
      });
    }),
  ).toStartWith("mac.example.test's certificate isn't one this instance trusts");
  expect(
    await failure(() => {
      throw new TypeError('fetch failed');
    }),
  ).toBe("mac.example.test isn't answering.");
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

test('pinned authorities count only for .local names', () => {
  const ca = createAuthority('Visor on Studio').certificate;

  const state = {
    config: {
      self: 'https://visor-lab.local:3141',
      key: `pil_${'a'.repeat(43)}`,
      group: { master: 'https://visor-lab.local:3141', members: [], at: 0 },
      shared: {},
      invites: [],
      cas: [ca],
    },
  } as never;

  expect(pinnedTls(state, 'https://visor-studio.local:3141')).toMatchObject({
    tls: { ca: expect.arrayContaining([ca]) },
  });
  expect(pinnedTls(state, 'https://visor.example.com')).toEqual({});

  const oneOff = createAuthority('Visor on Annex').certificate;

  expect(pinnedTls({} as never, 'https://visor-annex.local:3141', oneOff)).toMatchObject({
    tls: { ca: expect.arrayContaining([oneOff]) },
  });
  expect(pinnedTls({} as never, 'https://visor.example.com', oneOff)).toEqual({});
});
