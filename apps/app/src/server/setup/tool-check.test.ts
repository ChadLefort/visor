import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, readlink, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { requireTestHome } from '@visor/testing/isolation/isolation';

import { checkTools, linkTool } from './tool-check';
import type { ToolRunner } from './tool-check';

const testHome = requireTestHome();
const testShell = process.env.SHELL;
const testPath = process.env.PATH;
const cleanup: string[] = [];

afterEach(async () => {
  process.env.HOME = testHome;
  process.env.PATH = testPath;

  if (testShell === undefined) delete process.env.SHELL;
  else process.env.SHELL = testShell;

  for (const path of cleanup.splice(0)) await rm(path, { recursive: true, force: true });
});

const directory = async () => {
  const path = await mkdtemp(join(tmpdir(), 'visor-tools-'));

  cleanup.push(path);

  return path;
};

// oxlint-disable-next-line visor/comments -- the test home that @visor/testing makes
// Test isolation puts stand-ins for visor and others first on every PATH.
const WITHOUT_STAND_INS = '${PATH#*/.refusing-bin:}';

// oxlint-disable-next-line visor/comments -- login shells print profile output before the command runs
// The owner's home, and a login shell whose profile greets them before it reports Terminal's PATH.
const terminal = async (path: (home: string) => string) => {
  const home = await directory();
  const shell = join(await directory(), 'zsh');

  await writeFile(
    shell,
    `#!/bin/sh\necho 'Welcome back!'\nPATH="${path(home)}" /bin/sh -c "$2"\n`,
    { mode: 0o755 },
  );
  process.env.HOME = home;
  process.env.SHELL = shell;

  return home;
};

test('each tool is installed or not, signed in where it has a sign-in, with what to run', async () => {
  const own = join(await directory(), 'visor');
  const calls: string[] = [];

  await writeFile(own, '#!/bin/sh\n', { mode: 0o755 });

  const run: ToolRunner = async (command, args) => {
    calls.push([command, ...args].join(' '));

    if (command === 'jira') return { ok: false, output: '' };

    if (command === 'gh' && args[0] === 'auth') return { ok: false, output: '' };

    return { ok: true, output: `${command} 1.2.3\nmore` };
  };

  const checks = await checkTools({ run, ownCli: own, platform: 'darwin' });

  expect(checks).toEqual([
    { tool: 'git', installed: true, version: 'git 1.2.3' },
    {
      tool: 'gh',
      installed: true,
      signedIn: false,
      version: 'gh 1.2.3',
      fix: 'gh auth login --web',
    },
    { tool: 'jira', installed: false, fix: 'brew install ankitpokhrel/jira-cli/jira-cli' },
    { tool: 'visor', installed: true, version: `${own} 1.2.3` },
  ]);

  expect(calls).toContain(`${own} --version`);
  expect(calls).not.toContain('jira me');
});

test("a gh too old to check only its active account still shows it's signed in", async () => {
  const run: ToolRunner = async (_, args) => ({ ok: !args.includes('--active'), output: '' });

  expect((await checkTools({ run })).find(({ tool }) => tool === 'gh')).toMatchObject({
    installed: true,
    signedIn: true,
  });
});

test('on Linux, a missing tool comes with a command that runs there, or else says where it is', async () => {
  const run: ToolRunner = async () => ({ ok: false, output: '' });

  const missing = async (...commands: string[]) => {
    const checks = await checkTools({
      run,
      platform: 'linux',
      hasCommand: (name) => commands.includes(name),
    });

    return checks.slice(0, 3).map(({ fix, note }) => fix ?? note);
  };

  const jira = 'Install jira-cli from github.com/ankitpokhrel/jira-cli/releases.';

  expect(await missing()).toEqual([
    "Install git with your system's package manager.",
    'Install gh from cli.github.com.',
    jira,
  ]);

  expect(await missing('apt')).toEqual([
    'sudo apt install git',
    'Install gh from cli.github.com.',
    jira,
  ]);

  expect((await missing('dnf'))[1]).toBe('sudo dnf install gh');

  expect(await missing('pacman', 'brew')).toEqual([
    'sudo pacman -S git',
    'brew install gh',
    'brew install ankitpokhrel/jira-cli/jira-cli',
  ]);
});

const manifest = 'app.json';

test('a release offers its visor for Terminal', async () => {
  const bundled = await directory();

  await writeFile(join(bundled, 'visor'), '');

  const home = await terminal(() => WITHOUT_STAND_INS);

  process.env.PATH = `${testPath}:${join(home, '.local/bin')}`;

  const run: ToolRunner = async (command) => ({ ok: true, output: `${command} 3.0.0` });

  const visor = async () =>
    (await checkTools({ run, bundled, manifest, ownCli: '' })).find(({ tool }) => tool === 'visor');

  expect(await visor()).toMatchObject({ bundled: true, linkable: true });

  const bundle = { tools: bundled, manifest };
  const linked = await linkTool('visor', bundle);

  expect(linked.path).toBe(join(home, '.local/bin/visor'));
  expect(await readlink(linked.path)).toBe(join(bundled, 'visor'));
  expect(linked.addToPath).toEqual({
    line: 'export PATH="$HOME/.local/bin:$PATH"',
    profile: '~/.zshrc',
  });
  expect(await visor()).toMatchObject({ bundled: true, linkable: false });
  await expect(linkTool('visor', bundle)).rejects.toThrow('already exists');
  await expect(linkTool('visor', { tools: bundled })).rejects.toThrow();
});

test('a visor the shell already finds, such as one from Homebrew, needs no link', async () => {
  const bundled = await directory();
  const homebrew = await directory();

  await writeFile(join(bundled, 'visor'), '');
  await writeFile(join(homebrew, 'visor'), '');
  await terminal(() => `${homebrew}:/usr/bin:/bin`);

  const run: ToolRunner = async (command) => ({ ok: true, output: command });
  const checks = await checkTools({ run, bundled, manifest, ownCli: '' });

  expect(checks.find(({ tool }) => tool === 'visor')).toMatchObject({ linkable: false });
});

test("runs the owner's VISOR_CLI_PATH visor, and reports one it can't use", async () => {
  const bundled = await directory();
  const own = join(await directory(), 'visor');

  await writeFile(join(bundled, 'visor'), '');
  await writeFile(own, '#!/bin/sh\n', { mode: 0o755 });

  const calls: string[] = [];

  const run: ToolRunner = async (command) => {
    calls.push(command);

    return { ok: true, output: `${command} 3.0.0` };
  };

  const visor = async (ownCli: string) =>
    (await checkTools({ run, bundled, manifest, ownCli })).find((check) => check.tool === 'visor');

  expect(await visor(own)).toEqual({ tool: 'visor', installed: true, version: `${own} 3.0.0` });
  expect(calls).toContain(own);
  expect(await visor('bin/visor')).toEqual({
    tool: 'visor',
    installed: false,
    note: "VISOR_CLI_PATH has to be an absolute path, and bin/visor isn't.",
  });
});

test("with ~/.local/bin already on the login shell's PATH, the link needs nothing more", async () => {
  const bundled = await directory();

  await writeFile(join(bundled, 'visor'), '');
  await terminal((home) => `${join(home, '.local/bin')}:/usr/bin`);

  const linked = await linkTool('visor', { tools: bundled, manifest });

  expect(linked.addToPath).toBeUndefined();
});

test('a release lists its visor beside the tools it checks', async () => {
  const bundled = await directory();

  await writeFile(join(bundled, 'visor'), '');
  await terminal(() => WITHOUT_STAND_INS);

  const run: ToolRunner = async (command) => ({ ok: true, output: command });

  const checks = await checkTools({
    run,
    ownCli: '',
    bundled,
    manifest,
  });

  expect(checks.map((check) => check.tool)).toEqual(['git', 'gh', 'jira', 'visor']);
  expect(checks.find((check) => check.tool === 'visor')).toMatchObject({
    bundled: true,
    linkable: true,
  });
  expect((await checkTools({ run, ownCli: '' })).map((check) => check.tool)).toEqual([
    'git',
    'gh',
    'jira',
    'visor',
  ]);
});
