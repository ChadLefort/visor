import { expect, test } from 'bun:test';

import { forgetEnvironmentCopy } from '../src/server/local-backend/environment-copy';
import type { SecretStore } from '../src/server/local-backend/environment-copy';
import { memoryStore } from '../src/server/local-backend/environment-copy.fixture';
import { forgetOnStop, launchEnvironment, launcherStore } from './environment';

const home = '/Users/owner';
const values = { VISOR_BUNDLED_TOOLS: '/Applications/Visor.app/bin' };
const base = { HOME: home, PATH: '/usr/bin', ...values };

type ShellRead = { resolve: () => void; reject: (error: Error) => void };

const loginShell = (environment: () => NodeJS.ProcessEnv) => {
  let runs = 0;

  const reads: ShellRead[] = [];
  const answers: ((read: ShellRead) => void)[] = [];

  const reply = (answer: (read: ShellRead) => void) => {
    const read = reads.shift();

    if (read) answer(read);
    else answers.push(answer);
  };

  return {
    read: () =>
      new Promise<NodeJS.ProcessEnv>((resolve, reject) => {
        runs += 1;

        const run = runs;

        const read = {
          resolve: () => resolve({ ...environment(), STARSHIP_SESSION_KEY: `run-${run}` }),
          reject,
        };

        const answer = answers.shift();

        if (answer) answer(read);
        else reads.push(read);
      }),
    answer: () => reply((read) => read.resolve()),
    fail: (problem: string) =>
      reply((read) => read.reject(Object.assign(new Error('Owner shell failed'), { problem }))),
    runs: () => runs,
  };
};

const launch = (store: SecretStore | undefined, shell: ReturnType<typeof loginShell>) => {
  const events: string[] = [];
  const copyRead = Promise.withResolvers<void>();

  const decided = (event: string) => () => {
    events.push(event);
    copyRead.resolve();
  };

  const launched = launchEnvironment({
    store,
    home,
    values,
    readShell: shell.read,
    onCopy: decided('copy'),
    onNoCopy: decided('no copy'),
    onShell: () => events.push('shell'),
  });

  return { ...launched, events, copyRead: copyRead.promise };
};

test('a first launch waits for the login shell, then keeps a copy for the next', async () => {
  const { store, writes } = memoryStore();
  const shell = loginShell(() => ({ ...base, TOKEN: 'one' }));
  const first = launch(store, shell);
  let started = false;

  void first.environment.then(() => (started = true));
  // oxlint-disable-next-line visor/test-sleeps -- proves the launch keeps waiting for the shell, and no event marks an absence
  await Bun.sleep(0);
  expect(started).toBe(false);
  expect(first.events).toEqual(['no copy']);

  shell.answer();
  expect(await first.environment).toEqual({ ...base, TOKEN: 'one', STARSHIP_SESSION_KEY: 'run-1' });
  expect(await first.settled).toEqual({ from: 'login shell' });
  expect(first.events).toEqual(['no copy', 'shell']);
  expect(writes()).toBe(1);
});

test('the next launch starts from the copy at once and reads the shell behind it', async () => {
  const { store } = memoryStore();
  let token = 'one';
  const shell = loginShell(() => ({ ...base, TOKEN: token }));
  const first = launch(store, shell);

  shell.answer();
  await first.settled;

  const second = launch(store, shell);

  expect((await second.environment).TOKEN).toBe('one');
  expect(second.events).toEqual(['copy']);
  shell.answer();
  shell.answer();
  expect(await second.settled).toEqual({ from: 'last launch' });
  expect(shell.runs()).toBe(3);

  const third = launch(store, shell);

  shell.answer();
  expect(await third.settled).toEqual({ from: 'last launch' });
  expect(shell.runs()).toBe(4);

  token = 'two';

  const fourth = launch(store, shell);

  expect((await fourth.environment).TOKEN).toBe('one');
  shell.answer();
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
  expect(await failing.settled).toEqual({ from: 'login shell', shell: 'failed' });
  expect(writes()).toBe(0);
});

test("a login shell that can't be read leaves the copy in use and says so each launch", async () => {
  const { store, raw } = memoryStore();
  const shell = loginShell(() => ({ ...base, TOKEN: 'one' }));
  const first = launch(store, shell);

  shell.answer();
  await first.settled;

  const kept = raw();

  for (const _ of [1, 2]) {
    const failing = launch(store, shell);

    expect((await failing.environment).TOKEN).toBe('one');
    shell.fail('timed out');
    expect(await failing.settled).toEqual({ from: 'last launch', shell: 'timed out' });
    expect(raw()).toBe(kept);
  }

  const recovered = launch(store, shell);

  shell.answer();
  shell.answer();
  expect(await recovered.settled).toEqual({ from: 'last launch' });
});

test('without a copy, a failed shell read leaves the backend to read it itself', async () => {
  const { store, writes } = memoryStore();
  const shell = loginShell(() => base);
  const plain = launch(store, shell);

  shell.fail('too large');
  await expect(plain.environment).rejects.toThrow();
  expect(await plain.settled).toEqual({ from: 'login shell', shell: 'too large' });
  expect(writes()).toBe(0);
});

test('a copy forgotten while the launch reads the shell stays forgotten', async () => {
  for (const before of ['first launch', 'with a copy'] as const) {
    const { store, forgotten } = memoryStore();
    const shell = loginShell(() => base);

    if (before === 'with a copy') {
      const first = launch(store, shell);

      shell.answer();
      await first.settled;
    }

    const reading = launch(store, shell);

    await reading.copyRead;
    await forgetEnvironmentCopy(store);
    shell.answer();
    shell.answer();
    await reading.settled;
    expect(await forgotten()).toBe(true);
  }
});

const stoppable = (calls: string[], raw: () => string | null) => ({
  origin: 'http://127.0.0.1:3141',
  stopBackend: async () => {
    calls.push(`stopped with ${raw()}`);
  },
});

test('stopping or restarting the backend forgets the copy, after the backend stops', async () => {
  const { store, raw, put, forgotten } = memoryStore();
  const calls: string[] = [];

  put('a copy');

  const application = forgetOnStop(
    stoppable(calls, raw),
    () => forgetEnvironmentCopy(store),
    async () => ({ from: 'last launch' }),
  );

  await application.stopBackend();
  expect(calls).toEqual(['stopped with a copy']);
  expect(await forgotten()).toBe(true);
  expect(application.origin).toBe('http://127.0.0.1:3141');
});

test("a stop keeps the copy when this launch couldn't read the shell", async () => {
  const { store, raw, put } = memoryStore();
  const calls: string[] = [];

  put('a copy');

  await forgetOnStop(
    stoppable(calls, raw),
    () => forgetEnvironmentCopy(store),
    async () => ({ from: 'last launch', shell: 'timed out' }),
  ).stopBackend();

  expect(calls).toEqual(['stopped with a copy']);
  expect(raw()).toBe('a copy');
});

test('a forget the Keychain refuses says so with its code', async () => {
  const { store, raw } = memoryStore('ERR_SECRETS_INTERACTION_NOT_ALLOWED');
  const warnings: string[] = [];

  await forgetOnStop(
    stoppable([], raw),
    () => forgetEnvironmentCopy(store),
    async () => undefined,
    (message) => warnings.push(message),
  ).stopBackend();

  expect(warnings).toEqual([
    "Visor couldn't forget its copy of the login environment in the Keychain (ERR_SECRETS_INTERACTION_NOT_ALLOWED).",
  ]);
});

test('a launcher told to skip the Keychain never opens it, to read the copy or to forget it', async () => {
  const opened: string[] = [];

  const open = (): SecretStore => {
    opened.push('keychain');

    return memoryStore().store;
  };

  const skipped = launcherStore(async () => true, open);

  expect(await skipped.get()).toBeUndefined();
  expect(await skipped.forget()).toBeUndefined();
  expect(opened).toEqual([]);

  const shell = loginShell(() => base);
  const off = launch(await skipped.get(), shell);

  shell.answer();
  expect((await off.environment).HOME).toBe(home);
  expect(await off.settled).toEqual({ from: 'login shell' });

  const owner = launcherStore(async () => false, open);

  expect(await owner.get()).toBe(await owner.get());
  expect(await owner.forget()).toEqual({ forgotten: true });
  expect(opened).toEqual(['keychain']);
});
