import { expect, test } from 'bun:test';

import {
  LINK_INSTANCE_HEADER,
  LINK_NONCE_HEADER,
  LINK_SIGNATURE_HEADER,
  LINK_TIMESTAMP_HEADER,
} from '@visor/shared/link';

import { createSerial } from '@/server/runtime/serialize';
import { createAuthority } from '@/server/sharing/authority';

import { linkedState, LOCAL, REMOTE, signedPost } from './link-state.fixture';
import { createNonces } from './signing';
import {
  call,
  callToFile,
  type LinkOptions,
  type LinkState,
  pinnedTls,
  verifiedCaller,
} from './trade';

// An unlinked state whose calls all get `status` back with a plain error.
const answering = (status: number): LinkState => ({
  options: {
    fetch: (async () => Response.json({ error: `Status ${status}.` }, { status })) as unknown,
  } as LinkOptions,
  now: Date.now,
  nonces: createNonces(Date.now),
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

test('signed calls carry their own signature and never follow a redirect; joining sends none', async () => {
  const f = linkedState(() => new Response(null, { status: 204 }));

  await call(f.state, REMOTE, '/api/x', {});
  await callToFile(f.state, REMOTE, '/api/x', {}, '/nonexistent/file', {
    limit: 1024,
    timeoutMs: 1000,
  });
  await call(f.state, REMOTE, '/api/x', {}, { signed: false });

  const sent = f.requests.map(({ init }) => ({
    redirect: init?.redirect,
    headers: new Headers(init?.headers),
  }));

  for (const { redirect, headers } of sent.slice(0, 2)) {
    expect(redirect).toBe('error');
    expect(headers.get(LINK_INSTANCE_HEADER)).toBe(LOCAL);
    expect(headers.get(LINK_SIGNATURE_HEADER)).toMatch(/^[\w-]{86}$/);
  }

  expect(sent[0]?.headers.get(LINK_NONCE_HEADER)).not.toBe(sent[1]?.headers.get(LINK_NONCE_HEADER));
  expect([...(sent[2]?.headers.keys() ?? [])]).toEqual(['content-type']);
  expect(sent[2]?.redirect).toBeUndefined();
});

// What Remote sends Local, as Local's route receives it.
const fromRemote = (f: ReturnType<typeof linkedState>, change: Partial<Sent> = {}) => {
  const sent: Sent = { origin: LOCAL, path: '/api/x', body: '{"a":1}', at: Date.now(), ...change };
  const headers = new Headers(signedPost(f.remote, sent.origin, sent.path, sent.body, sent.at));

  return { method: 'POST', path: '/api/x', headers, body: new TextEncoder().encode('{"a":1}') };
};

type Sent = { origin: string; path: string; body: string; at: number };

test('a call counts only as its member signed it: for this instance, these bytes, now and once', () => {
  const f = linkedState();
  const good = fromRemote(f);

  expect(verifiedCaller(f.state, good)?.url).toBe(REMOTE);
  // The same call again is a replay.
  expect(verifiedCaller(f.state, good)).toBeUndefined();

  // Signed for another instance, another path or other bytes.
  expect(
    verifiedCaller(f.state, fromRemote(f, { origin: 'https://third.example' })),
  ).toBeUndefined();
  expect(verifiedCaller(f.state, fromRemote(f, { path: '/api/y' }))).toBeUndefined();
  expect(verifiedCaller(f.state, fromRemote(f, { body: '{"a":2}' }))).toBeUndefined();

  // Signed too long ago, or too far ahead.
  expect(verifiedCaller(f.state, fromRemote(f, { at: Date.now() - 61_000 }))).toBeUndefined();
  expect(verifiedCaller(f.state, fromRemote(f, { at: Date.now() + 61_000 }))).toBeUndefined();

  // A header changed after signing.
  const moved = fromRemote(f);

  moved.headers.set(LINK_TIMESTAMP_HEADER, String(Date.now() + 1));
  expect(verifiedCaller(f.state, moved)).toBeUndefined();

  // Signed with a key the group doesn't have for that member.
  const stranger = linkedState();

  expect(verifiedCaller(f.state, { ...fromRemote(stranger), path: '/api/x' })).toBeUndefined();

  expect(verifiedCaller(f.state, fromRemote(f))?.url).toBe(REMOTE);
});

test('pinned authorities count only for .local names', () => {
  const ca = createAuthority('Visor on Studio').certificate;

  const state = {
    config: {
      self: 'https://visor-lab.local:3141',
      group: { master: 'https://visor-lab.local:3141', members: [] },
      shared: {},
      invites: [],
      cas: [ca],
    },
  } as never;

  expect(pinnedTls(state, 'https://visor-studio.local:3141')).toMatchObject({
    tls: { ca: expect.arrayContaining([ca]) },
  });
  expect(pinnedTls(state, 'https://visor.example.com')).toEqual({});
  // A proxy's name may hold `.local` without being one.
  expect(pinnedTls(state, 'https://visor-studio.local.home.example')).toEqual({});

  const oneOff = createAuthority('Visor on Annex').certificate;

  expect(pinnedTls({} as never, 'https://visor-annex.local:3141', oneOff)).toMatchObject({
    tls: { ca: expect.arrayContaining([oneOff]) },
  });
  expect(pinnedTls({} as never, 'https://visor.example.com', oneOff)).toEqual({});
});
