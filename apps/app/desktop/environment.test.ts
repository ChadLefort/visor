import { expect, test } from 'bun:test';

import type { SecretStore } from '../src/server/local-backend/environment-copy';
import { launchEnvironment } from './environment';

// An in-memory store: the tests never open the Keychain.
const memoryStore = (failure?: string) => {
  let value: string | null = null;
  let writes = 0;

  const fail = () => {
    if (failure) throw Object.assign(new Error('refused'), { code: failure });
  };

  const store: SecretStore = {
    get: async () => {
      fail();

      return value;
    },
    set: async (next) => {
      fail();
      writes += 1;
      value = next;
    },
    delete: async () => true,
  };

  return { store, writes: () => writes };
};

const home = '/Users/owner';
const values = { VISOR_BUNDLED_TOOLS: '/Applications/Visor.app/bin' };
const base = { HOME: home, PATH: '/usr/bin', ...values };

// A login shell that answers when told to, with the environment it's given; a prompt's session
// key differs on every run.
const loginShell = (environment: () => NodeJS.ProcessEnv) => {
  let runs = 0;
  const pending: (() => void)[] = [];

  return {
    read: () =>
      new Promise<NodeJS.ProcessEnv>((resolve) => {
        runs += 1;
        pending.push(() => resolve({ ...environment(), STARSHIP_SESSION_KEY: `run-${runs}` }));
      }),
    answer: () => pending.shift()?.(),
    runs: () => runs,
  };
};

const launch = (store: SecretStore | undefined, shell: ReturnType<typeof loginShell>) => {
  const events: string[] = [];

  const launched = launchEnvironment({
    store,
    home,
    values,
    readShell: shell.read,
    onCopy: () => events.push('copy'),
    onShell: () => events.push('shell'),
  });

  return { ...launched, events };
};

// Lets queued promise work run, as the launch does between its steps.
const settle = () => Bun.sleep(0);

test('a first launch waits for the login shell, then keeps a copy for the next', async () => {
  const { store, writes } = memoryStore();
  const shell = loginShell(() => ({ ...base, TOKEN: 'one' }));
  const first = launch(store, shell);
  let started = false;

  void first.environment.then(() => (started = true));
  await settle();
  expect(started).toBe(false);

  shell.answer();
  expect(await first.environment).toEqual({ ...base, TOKEN: 'one', STARSHIP_SESSION_KEY: 'run-1' });
  expect(await first.settled).toEqual({ from: 'login shell' });
  expect(first.events).toEqual(['shell']);
  expect(writes()).toBe(1);
});

test('the next launch starts from the copy at once and reads the shell behind it', async () => {
  const { store } = memoryStore();
  let token = 'one';
  const shell = loginShell(() => ({ ...base, TOKEN: token }));
  const first = launch(store, shell);

  shell.answer();
  await first.settled;

  // The shell's session key differs, so it's read once more to tell that apart.
  const second = launch(store, shell);

  expect((await second.environment).TOKEN).toBe('one');
  expect(second.events).toEqual(['copy']);
  shell.answer();
  await settle();
  shell.answer();
  expect(await second.settled).toEqual({ from: 'last launch' });
  expect(shell.runs()).toBe(3);

  // Having learnt what moves, the copy needs one read when nothing else changed.
  const third = launch(store, shell);

  shell.answer();
  expect(await third.settled).toEqual({ from: 'last launch' });
  expect(shell.runs()).toBe(4);

  // A token the owner changed applies from the launch after; this one names it, never its value.
  token = 'two';

  const fourth = launch(store, shell);

  expect((await fourth.environment).TOKEN).toBe('one');
  shell.answer();
  await settle();
  shell.answer();

  const report = await fourth.settled;

  expect(report).toEqual({
    from: 'last launch',
    changes: { added: [], removed: [], changed: ['TOKEN'] },
  });
  expect(JSON.stringify(report)).not.toContain('two');

  const fifth = launch(store, shell);

  expect((await fifth.environment).TOKEN).toBe('two');
  shell.answer();
  expect(await fifth.settled).toEqual({ from: 'last launch' });
});

test('a Keychain that refuses leaves the launch as it always was, and says why', async () => {
  const shell = loginShell(() => base);
  const refused = launch(memoryStore('ERR_SECRETS_INTERACTION_NOT_ALLOWED').store, shell);

  shell.answer();
  expect((await refused.environment).HOME).toBe(home);
  expect(await refused.settled).toEqual({
    from: 'login shell',
    copy: { problem: 'unreadable', code: 'ERR_SECRETS_INTERACTION_NOT_ALLOWED' },
  });
});

test('without a store, as on Linux, every launch reads the login shell and keeps nothing', async () => {
  const shell = loginShell(() => base);
  const plain = launch(undefined, shell);

  shell.answer();
  expect((await plain.environment).HOME).toBe(home);
  expect(await plain.settled).toEqual({ from: 'login shell' });
});

test("a login shell that fails is the backend's to report, and leaves the copy alone", async () => {
  const { store, writes } = memoryStore();

  const failing = launchEnvironment({
    store,
    home,
    values,
    readShell: () => Promise.reject(new Error('shell failed')),
  });

  await expect(failing.environment).rejects.toThrow('shell failed');
  expect(await failing.settled).toEqual({ from: 'login shell' });
  expect(writes()).toBe(0);
});
