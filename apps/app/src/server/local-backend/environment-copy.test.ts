import { expect, test } from 'bun:test';

import {
  ENVIRONMENT_ITEM,
  forgetEnvironmentCopy,
  forgetEnvironmentOnSignOut,
  keychain,
  readEnvironmentCopy,
  saveEnvironmentCopy,
  type SecretStore,
} from './environment-copy';

// An in-memory store: the tests never open the Keychain.
const memoryStore = (failure?: { code: string }) => {
  let value: string | null = null;

  const fail = () => {
    if (failure) throw Object.assign(new Error('Keychain says no: secret-in-message'), failure);
  };

  const store: SecretStore = {
    get: async () => {
      fail();

      return value;
    },
    set: async (next) => {
      fail();
      value = next;
    },
    delete: async () => {
      fail();

      const had = value !== null;

      value = null;

      return had;
    },
  };

  return { store, raw: () => value, put: (next: string) => (value = next) };
};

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

test('keeps the environment for the next launch and reads it back as it was', async () => {
  const { store } = memoryStore();
  const moving = new Map([['PATH', [0]]]);

  expect(await readEnvironmentCopy(store, expected)).toBeUndefined();
  expect(await saveEnvironmentCopy(store, expected.home, { environment, moving })).toBeUndefined();
  expect(await readEnvironmentCopy(store, expected)).toEqual({ environment, moving });
  expect(await forgetEnvironmentCopy(store)).toBe(true);
  expect(await readEnvironmentCopy(store, expected)).toBeUndefined();
});

test("a copy for another account or install isn't used", async () => {
  const { store } = memoryStore();

  await saveEnvironmentCopy(store, expected.home, { environment, moving: new Map() });

  expect(await readEnvironmentCopy(store, { ...expected, home: '/Users/other' })).toEqual({
    problem: 'invalid',
  });
  // The app moved, so its tools are somewhere else now.
  expect(
    await readEnvironmentCopy(store, {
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
    'x'.repeat(70_000),
  ]) {
    put(text);
    expect(await readEnvironmentCopy(store, expected)).toEqual({ problem: 'invalid' });
  }

  put(
    JSON.stringify({
      version: 1,
      home: expected.home,
      environment: [...Object.entries(environment), ['__proto__', 'polluted']],
      moving: [],
    }),
  );

  const read = await readEnvironmentCopy(store, expected);

  if (!read || !('environment' in read)) throw new Error('The copy was not read.');

  expect(Object.getPrototypeOf(read.environment)).toBe(Object.prototype);
  expect(Object.hasOwn(read.environment, '__proto__')).toBe(true);
});

test('a Keychain that refuses says only its code, never its message', async () => {
  const { store } = memoryStore({ code: 'ERR_SECRETS_INTERACTION_NOT_ALLOWED' });

  expect(await readEnvironmentCopy(store, expected)).toEqual({
    problem: 'unreadable',
    code: 'ERR_SECRETS_INTERACTION_NOT_ALLOWED',
  });
  expect(
    await saveEnvironmentCopy(store, expected.home, { environment, moving: new Map() }),
  ).toEqual({
    problem: 'not saved',
    code: 'ERR_SECRETS_INTERACTION_NOT_ALLOWED',
  });
  expect(await forgetEnvironmentCopy(store)).toBe(false);

  const odd = memoryStore({ code: 'lowercase secret-in-code' });

  expect(await readEnvironmentCopy(odd.store, expected)).toEqual({ problem: 'unreadable' });
});

test("an environment too large to keep isn't saved", async () => {
  const { store, raw } = memoryStore();

  expect(
    await saveEnvironmentCopy(store, expected.home, {
      environment: { ...environment, LARGE: 'x'.repeat(70_000) },
      moving: new Map(),
    }),
  ).toEqual({ problem: 'too large' });
  expect(raw()).toBeNull();
});

test("Linux reads the login shell each launch, and the item is Visor's own", () => {
  expect(keychain('linux')).toBeUndefined();
  expect(ENVIRONMENT_ITEM.service).toBe('dev.visor.desktop');
  expect(ENVIRONMENT_ITEM.name).toBe(`login environment, Bun ${Bun.revision.slice(0, 12)}`);
});

test("signing out forgets the copy only in the app's own backend, run by its own Bun", () => {
  const forgot: string[] = [];
  const tools = '/Applications/Visor.app/Contents/Resources/app/bin';

  const signOut = (bundle: { tools?: string }, executable: string) =>
    forgetEnvironmentOnSignOut(bundle, executable, async () => {
      forgot.push(executable);

      return true;
    });

  signOut({ tools }, '/Applications/Visor.app/Contents/MacOS/bun');
  // A checkout's backend, and a test an agent runs with the app's environment.
  signOut({}, '/Applications/Visor.app/Contents/MacOS/bun');
  signOut({ tools }, '/Users/owner/.bun/bin/bun');

  expect(forgot).toEqual(['/Applications/Visor.app/Contents/MacOS/bun']);
});
