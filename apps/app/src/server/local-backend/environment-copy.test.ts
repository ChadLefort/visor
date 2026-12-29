import { afterEach, expect, test } from 'bun:test';

import { configure, getConfig } from '@logtape/logtape';
import type { LogRecord } from '@logtape/logtape';

import { forgetEnvironmentOnSignOut } from './environment-copy';

const tools = '/Applications/Visor.app/Contents/Resources/app/bin';
const app = { bundle: { tools }, executable: '/Applications/Visor.app/Contents/MacOS/bun' };

const restore: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const undo of restore.splice(0)) await undo();
});

const warningsFor = async (set: (value: string) => Promise<void>) => {
  const logging = getConfig();
  const records: LogRecord[] = [];

  await configure({
    sinks: { capture: (record) => void records.push(record) },
    loggers: [
      { category: ['visor', 'backend'], sinks: ['capture'], lowestLevel: 'warning' },
      { category: ['logtape', 'meta'], lowestLevel: 'warning' },
    ],
    reset: true,
  });
  restore.push(async () => {
    if (logging) await configure({ ...logging, reset: true });
  });
  await forgetEnvironmentOnSignOut(() => ({ set }), app);

  return records.map(({ message }) => message.join(''));
};

test("only the app's own backend, run by its own Bun, forgets the copy", async () => {
  const forgets = async (place: { bundle: { tools?: string }; executable: string }) => {
    const written: string[] = [];

    await forgetEnvironmentOnSignOut(
      () => ({ set: async (value) => void written.push(value) }),
      place,
    );

    return written;
  };

  expect(await forgets(app)).toEqual(['{"version":1,"forgotten":true}']);
  expect(await forgets({ ...app, bundle: {} })).toEqual([]);
  expect(await forgets({ ...app, executable: '/Users/owner/.bun/bin/bun' })).toEqual([]);
});

test('a Keychain that refuses is logged by its code, never by its message', async () => {
  const refuse = (code: string) =>
    warningsFor(async () => {
      throw Object.assign(new Error('Keychain says no: secret-in-message'), { code });
    });

  expect(await refuse('ERR_SECRETS_INTERACTION_NOT_ALLOWED')).toEqual([
    "Visor couldn't forget its copy of the login environment in the Keychain. ERR_SECRETS_INTERACTION_NOT_ALLOWED",
  ]);
  expect(await refuse('lowercase secret-in-code')).toEqual([
    "Visor couldn't forget its copy of the login environment in the Keychain.",
  ]);
});

test("a Keychain that doesn't answer in time doesn't hold up signing out", async () => {
  expect(await warningsFor(() => new Promise(() => {}))).toEqual([
    "Visor couldn't forget its copy of the login environment in the Keychain. TIMED_OUT",
  ]);
});
