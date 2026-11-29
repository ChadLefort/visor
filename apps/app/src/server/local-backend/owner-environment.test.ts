import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadOwnerEnvironment, shellProblem } from './owner-environment';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const fixture = async (body: string) => {
  const home = await mkdtemp(join(tmpdir(), 'visor-owner-environment-'));
  const shell = join(home, 'shell');

  roots.push(home);
  await writeFile(
    shell,
    `#!${process.execPath} --no-env-file\nconst fs = require('node:fs');\n${body}`,
    { mode: 0o700 },
  );

  return {
    home,
    shell,
    resolveHome: async () => home,
    environment: { HOME: '/isolated', PATH: '/usr/bin:/bin', ZDOTDIR: '/untrusted' },
  };
};

test('captures exported login-interactive environment without startup noise or ambient isolated HOME', async () => {
  const f = await fixture(`
    if (JSON.stringify(process.argv.slice(2)) !== JSON.stringify(['-lic', '/usr/bin/env -0 >&3'])) process.exit(9);
    if (process.env.ZDOTDIR || process.env.HOME === '/isolated') process.exit(9);
    console.log('startup noise with private-secret'); console.error('private-secret');
    fs.writeFileSync(3, Buffer.from('HOME=' + process.env.HOME + '\\0PATH=/fixture/tools:/usr/bin:/bin\\0EXPORTED_SECRET=private-secret\\0MULTILINE=a\\nb=c\\0'));
  `);

  const env = await loadOwnerEnvironment(f);

  expect(env).toEqual({
    HOME: f.home,
    PATH: '/fixture/tools:/usr/bin:/bin',
    EXPORTED_SECRET: 'private-secret',
    MULTILINE: 'a\nb=c',
  });
});

test("expands ~ in PATH, as .NET's installer writes it, and drops other relative entries", async () => {
  const f = await fixture(`
    fs.writeFileSync(3, Buffer.from('HOME=' + process.env.HOME + '\\0PATH=/usr/bin:~/.dotnet/tools:bin:/bin\\0'));
  `);

  const env = await loadOwnerEnvironment(f);

  expect(env.PATH).toBe(`/usr/bin:${f.home}/.dotnet/tools:/bin`);
});

test("starts the account's login shell from SHELL when no shell is given", async () => {
  const f = await fixture(
    `fs.writeFileSync(3, Buffer.from('HOME=' + process.env.HOME + '\\0PATH=/usr/bin\\0FROM=login-shell\\0'));`,
  );

  const env = await loadOwnerEnvironment({
    resolveHome: f.resolveHome,
    environment: { ...f.environment, SHELL: f.shell },
  });

  expect(env).toEqual({ HOME: f.home, PATH: '/usr/bin', FROM: 'login-shell' });
});

test('fails clearly without returning shell output for exit, malformed transfer, timeout and overflow', async () => {
  // Only the shell that never finishes gets a short deadline: a busy machine can take longer than
  // that just to start the others, which would then read as timed out.
  for (const [body, problem, timeoutMs] of [
    ["console.error('private-secret'); process.exit(7);", 'failed'],
    ["fs.writeFileSync(3, 'HOME=private-secret');", 'failed'],
    [String.raw`fs.writeFileSync(3, 'HOME=x\0PATH=relative\0');`, 'unusable'],
    ['setInterval(() => {}, 1000);', 'timed out', 200],
    ["fs.writeFileSync(3, 'private-secret'.repeat(1000));", 'too large'],
  ] as const) {
    const f = await fixture(body);
    const read = loadOwnerEnvironment({ ...f, timeoutMs, maxBytes: 1024 });

    await expect(read).rejects.toThrow(
      'Owner shell environment could not be loaded. Check login shell configuration.',
    );
    // The reason, for the log and Settings, never what the shell printed.
    expect(shellProblem(await read.catch((error: unknown) => error))).toBe(problem);
  }

  expect(shellProblem(new Error('anything else'))).toBe('failed');
});

test('starts with the owner environment before imports capture it, preserving the process and dependency store', async () => {
  const f = await fixture(
    String.raw`fs.writeFileSync(3, 'HOME=' + process.env.HOME + '\0PATH=/usr/bin:/bin\0OWNER_SNAPSHOT=from-shell\0');`,
  );

  const store = join(f.home, 'Library/pnpm/store');

  await mkdir(store, { recursive: true });
  await writeFile(join(store, 'dependency'), 'retained');

  const child = Bun.spawn(
    [
      process.execPath,
      '--no-env-file',
      new URL('./owner-environment.fixture.ts', import.meta.url).pathname,
      'enter',
      f.home,
      f.shell,
    ],
    {
      env: { HOME: f.home, PATH: '/usr/bin:/bin', OWNER_SNAPSHOT: 'before-shell' },
      stdout: 'pipe',
      stderr: 'pipe',
    },
  );

  const [output, error, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  expect(code, error).toBe(0);
  expect(JSON.parse(output)).toEqual({ pid: child.pid, home: f.home, captured: 'from-shell' });
  expect(await readFile(join(store, 'dependency'), 'utf8')).toBe('retained');
});

test('carries VISOR_CLI_PATH from the login shell to the backend as written, without expanding ~', async () => {
  const f = await fixture(`
    fs.writeFileSync(3, Buffer.from('HOME=' + process.env.HOME + '\\0PATH=/usr/bin\\0VISOR_CLI_PATH=~/bin/visor\\0'));
  `);

  expect((await loadOwnerEnvironment(f)).VISOR_CLI_PATH).toBe('~/bin/visor');
});
