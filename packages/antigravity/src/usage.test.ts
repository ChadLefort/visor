import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { AGY_USAGE } from './agy-usage.fixture';
import { hasAntigravityLogin, readAntigravityUsage } from './usage';

const folders: string[] = [];

afterEach(async () => {
  await Promise.all(
    folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

const store = (...logins: { providerId: string; type: 'oauth' | 'api_key' }[]) => ({
  list: async () => logins,
});

const signedIn = store({ providerId: 'antigravity', type: 'oauth' });

const fakeAgy = async (output: string, code = 0) => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-agy-'));
  const agy = join(folder, 'agy');

  folders.push(folder);
  await writeFile(join(folder, 'out'), output);
  await writeFile(
    agy,
    `#!/bin/sh\ncat '${join(folder, 'out')}'\necho 'agy says why' >&2\nexit ${code}\n`,
  );
  await chmod(agy, 0o755);

  return () => agy;
};

const read = (agy: () => string | undefined) =>
  readAntigravityUsage(signedIn, new AbortController().signal, agy);

test("only the owner's own Google sign-in counts as Antigravity being signed in", async () => {
  expect(await hasAntigravityLogin(signedIn)).toBe(true);
  expect(await hasAntigravityLogin(store({ providerId: 'antigravity', type: 'api_key' }))).toBe(
    false,
  );
  expect(await hasAntigravityLogin(store({ providerId: 'openai', type: 'oauth' }))).toBe(false);
  expect(
    await hasAntigravityLogin({
      list: async () => {
        throw new Error('Pi credentials are unavailable.');
      },
    }),
  ).toBe(false);
});

test('limits are never read, and agy never runs, for an owner who has not signed in', async () => {
  let looked = false;

  expect(
    await readAntigravityUsage(store(), new AbortController().signal, () => {
      looked = true;

      return undefined;
    }),
  ).toBeNull();
  expect(looked).toBe(false);
});

test("reads the limits from agy's own usage command", async () => {
  const account = await read(await fakeAgy(JSON.stringify(AGY_USAGE)));

  expect(account).toMatchObject({ status: 'success' });
  expect(account?.limits.map(({ label }) => label)).toEqual([
    'Gemini Weekly limit',
    'Gemini 5-hour limit',
    'Claude and GPT Weekly limit',
  ]);
});

test("a failed read is the provider's error, and a missing or older CLI is one to update", async () => {
  expect(
    await read(await fakeAgy(JSON.stringify({ status: 'ERROR', response: 'Not signed in.' }))),
  ).toMatchObject({
    status: 'error',
    errorCode: 'USAGE_UNAVAILABLE',
    errorReason: 'provider-error',
  });
  expect(await read(await fakeAgy('Unknown command: usage', 1))).toMatchObject({
    status: 'error',
    errorReason: 'needs-cli',
  });
  expect(await read(() => undefined)).toMatchObject({ status: 'error', errorReason: 'needs-cli' });
});
