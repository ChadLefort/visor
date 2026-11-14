import { expect, test } from 'bun:test';

import { encodeExtensionCode } from '@visor/shared/browser-extension';

import { chromeFixture } from '../testing/chrome.fixture';
import { createWorker } from '../worker';
import { createAuthority } from './authority';
import { createBackend } from './backend';
import { createPairingDraft } from './draft';

const DRAFT_KEY = 'visor-pairing-draft';

// A first run: nothing paired yet and no host access granted.
const firstRun = () => {
  const f = chromeFixture();

  delete f.local['visor-backend-pairing'];
  f.state.granted = false;

  return f;
};

const redeems = (f: ReturnType<typeof chromeFixture>) =>
  f.fetches.filter(({ url }) => url.pathname.endsWith('/redeem'));

const standalone = (f: ReturnType<typeof chromeFixture>) =>
  createPairingDraft(f.api, createBackend(f.api, createAuthority(), f.fetcher));

test('a typed code outlives the popup and clears once paired', async () => {
  const f = firstRun();
  const worker = createWorker(f.api, f.fetcher);

  expect(await worker.handle({ action: 'pair-draft' }, f.popup)).toEqual({
    ok: true,
    draft: null,
    connecting: false,
  });
  await worker.handle({ action: 'save-draft', code: f.code }, f.popup);

  // A reopened popup reads it back from the worker.
  expect(await worker.handle({ action: 'pair-draft' }, f.popup)).toEqual({
    ok: true,
    draft: { code: f.code, error: null },
    connecting: false,
  });
  expect(f.stored[DRAFT_KEY]).toEqual({ code: f.code, error: null });

  f.state.granted = true;
  expect(await worker.handle({ action: 'pair', code: f.code }, f.popup)).toMatchObject({
    ok: true,
    pairing: { origin: 'http://localhost:3141' },
  });
  expect(await worker.handle({ action: 'pair-draft' }, f.popup)).toEqual({
    ok: true,
    draft: null,
    connecting: false,
  });
  expect(f.stored).toEqual({});
});

test('clearing the field forgets the draft', async () => {
  const f = firstRun();
  const worker = createWorker(f.api, f.fetcher);

  await worker.handle({ action: 'save-draft', code: f.code }, f.popup);
  expect(await worker.handle({ action: 'save-draft', code: '' }, f.popup)).toEqual({
    ok: true,
    draft: null,
    connecting: false,
  });
  expect(f.stored).toEqual({});
});

test('granting host access pairs the saved code after the prompt closed the popup', async () => {
  const f = firstRun();
  const worker = createWorker(f.api, f.fetcher);
  let redeemed = () => {};

  const redeeming = new Promise<void>((resolve) => {
    redeemed = resolve;
  });

  f.state.onFetch = async (url) => {
    if (url.pathname.endsWith('/redeem')) redeemed();

    return undefined;
  };
  worker.register();
  await worker.handle({ action: 'save-draft', code: f.code }, f.popup);

  f.state.granted = true;
  f.granted.emit();
  await redeeming;

  // The popup, alive or reopened, asks for the same code and joins the worker's pairing.
  expect(await worker.handle({ action: 'pair', code: f.code }, f.popup)).toMatchObject({
    ok: true,
    pairing: { origin: 'http://localhost:3141' },
  });
  expect(redeems(f)).toHaveLength(1);
  expect(await worker.handle({ action: 'pair-status' }, f.popup)).toMatchObject({
    pairing: { origin: 'http://localhost:3141' },
  });
  expect(f.stored).toEqual({});

  // A later popup press with the redeemed code keeps the pairing rather than redeeming it again.
  expect((await worker.handle({ action: 'pair', code: f.code }, f.popup)).ok).toBe(true);
  expect(redeems(f)).toHaveLength(1);
});

test('the worker pairs a draft on its own once access arrives', async () => {
  const f = firstRun();
  const draft = standalone(f);

  await draft.save(f.code);
  await draft.resume();
  expect(redeems(f)).toHaveLength(0);

  f.state.granted = true;
  await draft.resume();
  expect(redeems(f)).toHaveLength(1);
  expect(await draft.status()).toEqual({ draft: null, connecting: false });
  expect(f.local['visor-backend-pairing']).toMatchObject({ origin: 'http://localhost:3141' });
});

test.each([
  {
    name: 'a wrong or used code',
    fetch: async () => new Response(null, { status: 400 }),
    error: 'The connection code is invalid, expired or already used.',
  },
  {
    name: 'Visor not running',
    fetch: async () => {
      throw new TypeError('connection refused');
    },
    error: 'Cannot reach Visor.',
  },
])('$name keeps the code with the reason, and a later grant does not retry it', async (story) => {
  const f = firstRun();
  const draft = standalone(f);

  f.state.onFetch = story.fetch;
  await draft.save(f.code);
  f.state.granted = true;
  await expect(draft.resume()).rejects.toThrow(story.error);

  const { draft: kept, connecting } = await draft.status();

  expect(connecting).toBe(false);
  expect(kept?.code).toBe(f.code);
  expect(kept?.error).toContain(story.error);

  await draft.resume();
  expect(redeems(f)).toHaveLength(1);

  // Typing again clears the reason.
  expect((await draft.save(f.code)).draft).toEqual({ code: f.code, error: null });
});

test('a grant never replaces an existing pairing or pairs a malformed draft', async () => {
  const paired = chromeFixture();
  const draft = standalone(paired);

  await draft.save(paired.code);
  await draft.resume();
  expect(redeems(paired)).toHaveLength(0);
  expect(paired.local['visor-backend-pairing']).toMatchObject({ token: paired.token });

  const f = firstRun();
  const malformed = standalone(f);

  f.state.granted = true;
  await malformed.save('visor-extension:nonsense');
  await malformed.resume();
  expect(f.fetches).toHaveLength(0);
});

test('a late failure for an older code leaves the newer draft alone', async () => {
  const f = firstRun();
  const draft = standalone(f);
  const older = encodeExtensionCode({ origin: 'http://localhost:3141', claim: 'o'.repeat(43) });
  let fail = () => {};
  let reached = () => {};

  const redeeming = new Promise<void>((resolve) => {
    reached = resolve;
  });

  f.state.granted = true;
  f.state.onFetch = (url) =>
    url.pathname.endsWith('/redeem')
      ? new Promise((resolve) => {
          fail = () => resolve(new Response(null, { status: 400 }));
          reached();
        })
      : Promise.resolve(undefined);

  const pairing = draft.pair(older);

  await redeeming;
  await draft.save(f.code);
  fail();
  await expect(pairing).rejects.toThrow();
  expect((await draft.status()).draft).toEqual({ code: f.code, error: null });
});
