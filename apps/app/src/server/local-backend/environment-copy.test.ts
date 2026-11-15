import { expect, test } from 'bun:test';

import {
  ENVIRONMENT_ITEM,
  forgetEnvironmentCopy,
  forgetFromBackend,
  FORGOTTEN,
  keychain,
  readEnvironmentCopy,
  runsAppBun,
  saveEnvironmentCopy,
} from './environment-copy';
import { memoryStore } from './environment-copy.fixture';

// What a launch got back, without the raw text it keeps for its save.
const read = async (...args: Parameters<typeof readEnvironmentCopy>) =>
  (await readEnvironmentCopy(...args)).result;

const expected = {
  home: '/Users/owner',
  values: { VISOR_BUNDLED_TOOLS: '/Applications/Visor.app/bin' },
};

const environment = {
  HOME: '/Users/owner',
  PATH: '/opt/bin:/usr/bin',
  VISOR_BUNDLED_TOOLS: '/Applications/Visor.app/bin',
  JIRA_API_TOKEN: 'secret-token',
};

test('keeps the environment for the next launch, reads it back, and forgets it', async () => {
  const { store, raw } = memoryStore();
  const moving = new Map([['PATH', [0]]]);

  expect(await readEnvironmentCopy(store, expected)).toEqual({ text: null });
  expect(
    await saveEnvironmentCopy(store, expected.home, { environment, moving }, null),
  ).toBeUndefined();
  expect(await read(store, expected)).toEqual({ environment, moving });
  expect(await forgetEnvironmentCopy(store)).toEqual({ forgotten: true });
  // Only a mark is left, with nothing of the environment in it.
  expect(raw()).toBe(FORGOTTEN);
  expect(await readEnvironmentCopy(store, expected)).toEqual({ text: FORGOTTEN });
  expect(await forgetEnvironmentCopy(undefined)).toEqual({ forgotten: false });
});

// Signing out or stopping the backend while a launch reads the shell forgets the copy first.
test('a save over a copy that changed since the launch read it leaves it alone', async () => {
  const { store, raw, writes } = memoryStore();

  await forgetEnvironmentCopy(store);
  expect(
    await saveEnvironmentCopy(store, expected.home, { environment, moving: new Map() }, null),
  ).toBeUndefined();
  expect(raw()).toBe(FORGOTTEN);
  expect(writes()).toBe(1);
});

test("a copy for another account or install isn't used", async () => {
  const { store } = memoryStore();

  await saveEnvironmentCopy(store, expected.home, { environment, moving: new Map() }, null);

  expect(await read(store, { ...expected, home: '/Users/other' })).toEqual({
    problem: 'invalid',
  });
  // The app moved, so its tools are somewhere else now.
  expect(
    await read(store, {
      ...expected,
      values: { VISOR_BUNDLED_TOOLS: '/elsewhere' },
    }),
  ).toEqual({ problem: 'invalid' });
});

test("a damaged copy isn't used, and a name can't reach an object's prototype", async () => {
  const { store, put } = memoryStore();

  for (const text of [
    'not json',
    JSON.stringify({ version: 2, home: expected.home, environment: [], moving: [] }),
    JSON.stringify({
      version: 1,
      home: expected.home,
      environment: [
        ['HOME', expected.home],
        ['PATH', '/a'],
        ['PATH', '/b'],
      ],
      moving: [],
    }),
    JSON.stringify({
      version: 1,
      home: expected.home,
      environment: [['NOT A NAME', 'x']],
      moving: [],
    }),
    // The shell parser splits on NUL, so no value of its has one.
    JSON.stringify({
      version: 1,
      home: expected.home,
      environment: [...Object.entries(environment), ['SPLIT', 'a\0b']],
      moving: [],
    }),
    'x'.repeat(70_000),
  ]) {
    put(text);
    expect(await read(store, expected)).toEqual({ problem: 'invalid' });
  }

  put(
    JSON.stringify({
      version: 1,
      home: expected.home,
      environment: [...Object.entries(environment), ['__proto__', 'polluted']],
      moving: [],
    }),
  );

  const copy = await read(store, expected);

  if (!copy || !('environment' in copy)) throw new Error('The copy was not read.');

  expect(Object.getPrototypeOf(copy.environment)).toBe(Object.prototype);
  expect(Object.hasOwn(copy.environment, '__proto__')).toBe(true);
});

test('a Keychain that refuses says only its code, never its message', async () => {
  const { store } = memoryStore('ERR_SECRETS_INTERACTION_NOT_ALLOWED');

  expect(await readEnvironmentCopy(store, expected)).toEqual({
    text: undefined,
    result: { problem: 'unreadable', code: 'ERR_SECRETS_INTERACTION_NOT_ALLOWED' },
  });
  expect(
    await saveEnvironmentCopy(store, expected.home, { environment, moving: new Map() }, null),
  ).toEqual({
    problem: 'not saved',
    code: 'ERR_SECRETS_INTERACTION_NOT_ALLOWED',
  });
  expect(await forgetEnvironmentCopy(store)).toEqual({
    forgotten: false,
    code: 'ERR_SECRETS_INTERACTION_NOT_ALLOWED',
  });

  const odd = memoryStore('lowercase secret-in-code');

  expect(await read(odd.store, expected)).toEqual({ problem: 'unreadable' });
});

// A stalled securityd falls back to the login shell rather than holding the launch.
test("a Keychain that doesn't answer in time counts as unreadable", async () => {
  const stalled = memoryStore();

  stalled.hold();
  expect(await read(stalled.store, expected, 20)).toEqual({
    problem: 'unreadable',
    code: 'TIMED_OUT',
  });
  stalled.release();
});

test("an environment too large to keep isn't saved", async () => {
  const { store, raw } = memoryStore();

  expect(
    await saveEnvironmentCopy(
      store,
      expected.home,
      { environment: { ...environment, LARGE: 'x'.repeat(70_000) }, moving: new Map() },
      null,
    ),
  ).toEqual({ problem: 'too large' });
  expect(raw()).toBeNull();
});

test("Linux reads the login shell each launch, and the item is Visor's own", () => {
  expect(keychain('linux')).toBeUndefined();
  expect(ENVIRONMENT_ITEM.service).toBe('dev.visor.desktop');
  expect(ENVIRONMENT_ITEM.name).toBe(`login environment, Bun ${Bun.revision.slice(0, 12)}`);
});

test("only the app's own backend, run by its own Bun, forgets the copy", async () => {
  const tools = '/Applications/Visor.app/Contents/Resources/app/bin';

  expect(runsAppBun({ tools }, '/Applications/Visor.app/Contents/MacOS/bun')).toBe(true);
  // A checkout's backend, and a test an agent runs with the app's environment.
  expect(runsAppBun({}, '/Applications/Visor.app/Contents/MacOS/bun')).toBe(false);
  expect(runsAppBun({ tools }, '/Users/owner/.bun/bin/bun')).toBe(false);

  // As signing out and turning the copy off in Settings do.
  const { store, raw, put } = memoryStore();

  put('a copy');
  await forgetFromBackend(() => forgetEnvironmentCopy(store), false);
  expect(raw()).toBe('a copy');
  await forgetFromBackend(() => forgetEnvironmentCopy(store), true);
  expect(raw()).toBe(FORGOTTEN);
});

// A stalled securityd can't hold up a stop.
test("a forget the Keychain doesn't answer in time gives up with a code", async () => {
  const stalled = memoryStore();
  const set = stalled.store.set;

  stalled.store.set = (value) =>
    new Promise((resolve) => setTimeout(() => resolve(set(value)), 5000));

  const started = performance.now();

  expect(await forgetEnvironmentCopy(stalled.store)).toEqual({
    forgotten: false,
    code: 'TIMED_OUT',
  });
  expect(performance.now() - started).toBeLessThan(3000);
});
